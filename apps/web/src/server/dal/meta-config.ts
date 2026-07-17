import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { metaConfigView, parseStoredMeta, type MetaConfigView, type StoredMeta } from "@/lib/meta";
import { updateMetaConfigSchema } from "@/lib/schemas/meta";
import { encryptSecret, isEncryptionConfigured } from "@/server/services/crypto";

import { requireCan, requireContext, type DalDeps } from "./context";
import { NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Per-tenant Meta (Messenger/WhatsApp) config DAL (issue #14; SPEC §10.7, §11).
 *
 * Mirrors the branding DAL (`tenants.ts`): the `Tenant` row is keyed by `id`, so
 * every query is pinned to the caller's OWN `ctx.tenantId` (no cross-tenant
 * write, no existence oracle). Gated by `branding:edit` (Admin+) — reusing the
 * existing settings-surface action rather than minting a new one.
 *
 * SECURITY: Page/WA ACCESS tokens are AES-GCM encrypted BEFORE they touch
 * storage, and NO getter ever returns a token — only booleans + routing ids
 * (`MetaConfigView`). The config is merged into `settings.meta`, preserving other
 * `settings` keys (matching config, office hours).
 */

function requireOwnTenant(ctx: { tenantId: string | null }): string {
  if (!ctx.tenantId) throw new NotFoundError();
  return ctx.tenantId;
}

/** Read the caller's own (non-secret) Meta config. Admin+ (`branding:edit`). */
export async function getMyMetaConfig(deps?: DalDeps): Promise<MetaConfigView> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "branding:edit");
  const tenantId = requireOwnTenant(ctx);

  const row = await ctx.prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true },
  });
  if (!row) throw new NotFoundError();
  return metaConfigView(parseStoredMeta(row.settings));
}

/**
 * Update the caller's own Meta config. `id` must equal the caller's tenant (else
 * `NotFoundError`). Tokens are encrypted at rest; setting a token requires
 * `TOKEN_ENCRYPTION_KEY` (else `ValidationError`). `null` clears a field.
 * Returns the non-secret view — never a token.
 */
export async function updateMyMetaConfig(
  id: string,
  input: unknown,
  deps?: DalDeps,
): Promise<MetaConfigView> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "branding:edit");
  const tenantId = requireOwnTenant(ctx);
  if (id !== tenantId) throw new NotFoundError();

  const parsed = updateMetaConfigSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const patch = parsed.data;

  const settingTokens = patch.pageToken != null || patch.waToken != null;
  if (settingTokens && !isEncryptionConfigured()) {
    throw new ValidationError(
      "Token encryption is not configured on this deployment (set TOKEN_ENCRYPTION_KEY).",
    );
  }

  const row = await ctx.prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true },
  });
  if (!row) throw new NotFoundError();

  // Merge over the CURRENT stored meta, preserving other `settings` keys.
  const currentSettings =
    row.settings && typeof row.settings === "object" && !Array.isArray(row.settings)
      ? (row.settings as Record<string, unknown>)
      : {};
  const meta: StoredMeta = { ...parseStoredMeta(row.settings) };

  const applyPlain = (key: "pageId" | "phoneNumberId", value: string | null | undefined) => {
    if (value === undefined) return;
    if (value === null) delete meta[key];
    else meta[key] = value;
  };
  applyPlain("pageId", patch.pageId);
  applyPlain("phoneNumberId", patch.phoneNumberId);

  const applyToken = (enc: "encryptedPageToken" | "encryptedWaToken", value: string | null | undefined) => {
    if (value === undefined) return;
    if (value === null) delete meta[enc];
    else meta[enc] = encryptSecret(value);
  };
  applyToken("encryptedPageToken", patch.pageToken);
  applyToken("encryptedWaToken", patch.waToken);

  const nextSettings = { ...currentSettings, meta };

  await ctx.prisma.tenant.update({
    where: { id: tenantId },
    data: { settings: nextSettings as unknown as Prisma.InputJsonValue },
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tenant.meta.update",
    entityType: "Tenant",
    entityId: tenantId,
    // Field NAMES only — never a token value.
    diff: { fields: Object.keys(patch) },
  });

  return metaConfigView(meta);
}
