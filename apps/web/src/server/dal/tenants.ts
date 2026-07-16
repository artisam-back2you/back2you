import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { updateBrandingSchema, type TenantBranding } from "@/lib/schemas/tenant";
import { checkContrast, type BrandColors } from "@/lib/theme";
import { invalidateTenantBranding } from "@/server/services/branding-cache";

import { requireCan, requireContext, type DalDeps } from "./context";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Tenant branding DAL (SPEC §8.2 `/settings`, §17.7; BRAND.md §8; issue #15).
 *
 * White-labeling lets a tenant Admin re-skin ONLY their own tenant. The `Tenant`
 * row is keyed by `id` (not `tenantId`), so it is deliberately NOT part of the
 * `scoped()` facade — instead these functions pin every query to the caller's
 * OWN `ctx.tenantId`, so a tenant can only ever read/write its own branding.
 * SuperAdmin (null tenant) has no "own tenant" and is bounced to an explicit
 * admin path (out of scope here) — matching `admin.ts`.
 *
 * Follows the mandatory DAL pattern (AGENT.md §3): context → RBAC
 * (`branding:edit`, Admin+) → tenant-pinned query → audit. Two extra gates make
 * this surface safe: input is Zod-validated (`updateBrandingSchema`) AND the
 * source colors are contrast-checked (`checkContrast`, WCAG AA) before persist.
 */

const BRANDING_SELECT = {
  displayName: true,
  brandColors: true,
  logoUrl: true,
  fontFamily: true,
} as const;

/** Coerce the stored `brandColors` Json into a `BrandColors` (or null). */
function asBrandColors(value: Prisma.JsonValue | null): BrandColors | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const primary = (value as Record<string, unknown>).primary;
  return typeof primary === "string" ? (value as unknown as BrandColors) : null;
}

/** Require a concrete own-tenant; a null-tenant SuperAdmin can't edit "its" branding here. */
function requireOwnTenant(ctx: { tenantId: string | null }): string {
  if (!ctx.tenantId) {
    throw new ForbiddenError(
      "SuperAdmin has no own tenant; use an explicit admin function to edit a tenant's branding.",
    );
  }
  return ctx.tenantId;
}

/** Read the caller's own tenant branding. Admin+ (`branding:edit`). */
export async function getMyTenantBranding(deps?: DalDeps): Promise<TenantBranding> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "branding:edit");
  const tenantId = requireOwnTenant(ctx);

  const row = await ctx.prisma.tenant.findUnique({
    where: { id: tenantId },
    select: BRANDING_SELECT,
  });
  if (!row) throw new NotFoundError();

  return {
    displayName: row.displayName,
    brandColors: asBrandColors(row.brandColors),
    logoUrl: row.logoUrl,
    fontFamily: row.fontFamily,
  };
}

/**
 * Update the caller's own tenant branding. `id` is the REST path id and MUST
 * equal the caller's tenant — any other id resolves to `NotFoundError` (no
 * cross-tenant write, no existence oracle). Rejects source colors that fail WCAG
 * AA (`ValidationError`), audits the change, and invalidates the branding cache.
 */
export async function updateMyTenantBranding(
  id: string,
  input: unknown,
  deps?: DalDeps,
): Promise<TenantBranding> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "branding:edit");
  const tenantId = requireOwnTenant(ctx);

  // A path id that isn't the caller's tenant is "not found" — never a 403 oracle.
  if (id !== tenantId) throw new NotFoundError();

  const parsed = updateBrandingSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const patch = parsed.data;

  // Semantic gate: every supplied source color must read white text at AA.
  if (patch.brandColors) {
    const violations = checkContrast(patch.brandColors);
    if (violations.length > 0) {
      const roles = violations.map((v) => v.role).join(", ");
      throw new ValidationError(
        `These colors fail WCAG AA contrast for white text and were rejected: ${roles}.`,
      );
    }
  }

  const data: Prisma.TenantUpdateInput = {
    ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
    ...(patch.brandColors !== undefined
      ? { brandColors: patch.brandColors as unknown as Prisma.InputJsonValue }
      : {}),
    ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
    ...(patch.fontFamily !== undefined ? { fontFamily: patch.fontFamily } : {}),
  };

  // Tenant-pinned update: `where: { id: tenantId }` is the caller's own tenant.
  const updated = await ctx.prisma.tenant.update({
    where: { id: tenantId },
    data,
    select: BRANDING_SELECT,
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tenant.branding.update",
    entityType: "Tenant",
    entityId: tenantId,
    diff: { fields: Object.keys(data) },
  });

  // Drop the cached branding so the next request re-skins from fresh data.
  await invalidateTenantBranding(tenantId);

  return {
    displayName: updated.displayName,
    brandColors: asBrandColors(updated.brandColors),
    logoUrl: updated.logoUrl,
    fontFamily: updated.fontFamily,
  };
}
