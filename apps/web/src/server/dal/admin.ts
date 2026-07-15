import "server-only";

import type { Item } from "@/generated/prisma/client";

import { isSuperAdmin } from "@/server/auth/rbac";

import { requireContext, type DalDeps } from "./context";
import { ForbiddenError } from "./errors";

/**
 * SuperAdmin-only admin DAL (SPEC §2, AGENT.md §3).
 *
 * SuperAdmin has `tenantId = null` and therefore CANNOT use the tenant-scoped
 * facade (`scoped()` throws for a null tenant). Cross-tenant access is legitimate
 * for SuperAdmin ONLY, and ONLY through these explicit, clearly-named functions
 * that take an EXPLICIT `targetTenantId`. This keeps cross-tenant reach off the
 * normal scoped path — regular DAL code can never leak across tenants.
 */

/** Guard: throw unless the caller is a SuperAdmin. */
function requireSuperAdmin(ctx: { user: Parameters<typeof isSuperAdmin>[0] }) {
  if (!isSuperAdmin(ctx.user)) throw new ForbiddenError();
}

/**
 * Cross-tenant item listing for support/provisioning. SuperAdmin only; the
 * target tenant is passed EXPLICITLY (never implicit), making the cross-tenant
 * intent auditable at the call site.
 */
export async function adminListItemsForTenant(
  targetTenantId: string,
  deps?: DalDeps,
): Promise<Item[]> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);

  // Explicit tenant filter on the RAW client — deliberately not scoped(), because
  // this function's whole purpose is authorized cross-tenant access.
  return ctx.prisma.item.findMany({
    where: { tenantId: targetTenantId },
    orderBy: { foundAt: "desc" },
  }) as Promise<Item[]>;
}
