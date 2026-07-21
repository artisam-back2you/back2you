import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  registerPushTokenSchema,
  revokePushTokenSchema,
  type RegisterPushTokenInput,
  type RevokePushTokenInput,
} from "@/lib/schemas/push-token";

import { writeAudit } from "./audit";
import { requireContext, type DalDeps } from "./context";
import { ConflictError, ValidationError } from "./errors";

/**
 * Push device-token registry DAL (issue #51; AGENT.md §3).
 *
 * STRICTLY SELF-SCOPED: any authenticated tenant user may register/revoke
 * their OWN devices only — the user id always comes from the session context,
 * never from input, and every query runs through `ctx.scoped()` (own tenant by
 * construction). There is deliberately no RBAC action: owning a session IS the
 * authorization to manage that session's devices (mirrors the notifications
 * self-scope). SuperAdmin has no tenant and is bounced by `scoped()`.
 *
 * SECURITY: the token is a delivery credential — it is never echoed back,
 * never logged, and never written into an audit diff (AGENT.md §9).
 */

export interface RegisteredPushToken {
  id: string;
  platform: string;
  createdAt: Date;
}

/**
 * Register (or refresh) the caller's device token. Upsert by token: the same
 * physical device re-registering — after a re-login as another user — re-homes
 * the token to the CURRENT user instead of duplicating it. A token already
 * registered under a DIFFERENT tenant surfaces as `ConflictError` (the scoped
 * upsert cannot see, and must not silently steal, a foreign tenant's row).
 */
export async function registerPushToken(
  input: RegisterPushTokenInput,
  deps: DalDeps = {},
): Promise<RegisteredPushToken> {
  const parsed = registerPushTokenSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();

  const ctx = await requireContext(deps);
  const now = new Date();
  let row: RegisteredPushToken;
  try {
    row = (await ctx.scoped().pushToken.upsert({
      where: { token: parsed.data.token },
      update: { userId: ctx.user.userId, platform: parsed.data.platform, lastSeenAt: now },
      // tenantId is injected by scoped(); the cast mirrors the locations DAL.
      create: {
        userId: ctx.user.userId,
        platform: parsed.data.platform,
        token: parsed.data.token,
      } as Prisma.PushTokenUncheckedCreateInput,
      select: { id: true, platform: true, createdAt: true },
    })) as RegisteredPushToken;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      throw new ConflictError("This device token is already registered elsewhere.");
    }
    throw e;
  }

  await writeAudit(ctx.prisma, ctx.user, {
    action: "push_token.register",
    entityType: "PushToken",
    entityId: row.id,
    diff: { platform: parsed.data.platform }, // never the token value
  });
  return { id: row.id, platform: row.platform, createdAt: row.createdAt };
}

/**
 * Revoke ONE of the caller's own device tokens. `deleteMany` narrowed to the
 * session user (+ tenant via `scoped()`), so another user's token — same or
 * foreign tenant — is simply untouched: no cross-user oracle, no throw.
 */
export async function revokePushToken(
  input: RevokePushTokenInput,
  deps: DalDeps = {},
): Promise<{ revoked: boolean }> {
  const parsed = revokePushTokenSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();

  const ctx = await requireContext(deps);
  const r = await ctx.scoped().pushToken.deleteMany({
    where: { token: parsed.data.token, userId: ctx.user.userId },
  });
  const revoked = r.count > 0;
  if (revoked) {
    await writeAudit(ctx.prisma, ctx.user, {
      action: "push_token.revoke",
      entityType: "PushToken",
      diff: undefined, // never the token value
    });
  }
  return { revoked };
}
