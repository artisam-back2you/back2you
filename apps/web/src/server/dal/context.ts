import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";

import { getCurrentUser, type AuthUser } from "@/server/auth/context";
import { can, type Action, type ResourceRef } from "@/server/auth/rbac";
import { prisma as defaultPrisma } from "@/server/db";

import { ForbiddenError, UnauthorizedError } from "./errors";
import { scoped, type ScopedClient } from "./scoped";

/**
 * The DAL request context and its guards (AGENT.md §3).
 *
 * Every DAL function begins by calling `requireContext()` (fail-closed session
 * resolution) then `requireCan()` (RBAC), and touches the DB only via
 * `ctx.scoped()`. The `deps` seam lets unit tests inject a fake user + fake
 * Prisma so the whole DAL can be exercised without a cookie or database.
 */

/** Test/override seam: swap the resolved user and/or Prisma client. */
export interface DalDeps {
  user?: AuthUser;
  prisma?: PrismaClient;
}

export interface DalContext {
  readonly user: AuthUser;
  readonly tenantId: string | null;
  readonly prisma: PrismaClient;
  /** Tenant-scoped Prisma facade. Throws for SuperAdmin (use admin fns instead). */
  scoped(): ScopedClient;
}

/**
 * Resolve the authenticated context or fail closed. Throws `UnauthorizedError`
 * when there is no resolvable session — no DAL mutation or read proceeds without
 * an identity.
 */
export async function requireContext(deps: DalDeps = {}): Promise<DalContext> {
  const user = deps.user ?? (await getCurrentUser());
  if (!user) throw new UnauthorizedError();

  const client = deps.prisma ?? defaultPrisma;
  return {
    user,
    tenantId: user.tenantId,
    prisma: client,
    scoped: () => scoped(client, { tenantId: user.tenantId }),
  };
}

/**
 * Authorize an action against the central RBAC policy, throwing `ForbiddenError`
 * on denial. Optionally pass a resource for the tenant-boundary check.
 */
export function requireCan(
  ctx: DalContext,
  action: Action,
  resource?: ResourceRef,
): void {
  if (!can(ctx.user, action, resource)) {
    throw new ForbiddenError();
  }
}
