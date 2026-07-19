import "server-only";

import type { Role } from "@/generated/prisma/enums";
import { createUserSchema, updateUserSchema, type UserView } from "@/lib/schemas/user";
import { hashPassword } from "@/server/auth/password";

import { requireCan, requireContext, type DalDeps } from "./context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Tenant user-management DAL (SPEC §2, §8.2, §10.6; issue #45; AGENT.md §3).
 *
 * The own-tenant user-administration surface — an Admin invites/creates/updates/
 * deactivates users and assigns roles WITHIN their own tenant. Every function is
 * gated by `user:manage` (SUPER_ADMIN, ADMIN) and reads/writes through the
 * tenant-scoped facade (`ctx.scoped().user`), so a query can never touch another
 * tenant's users. SuperAdmin (null tenant) has no "own tenant" here and is
 * bounced to the explicit admin path — matching `tenants.ts`/`meta-config.ts`.
 *
 * Security invariants:
 *   - `passwordHash` is NEVER selected into a return value.
 *   - a tenant Admin can only assign tenant roles (ADMIN/STAFF/DEFAULT); the Zod
 *     enum has no SUPER_ADMIN, so it can't be granted through this surface.
 *   - the last active Admin in a tenant can't be demoted or deactivated (lockout
 *     guard).
 */

/** Fields safe to return — deliberately excludes `passwordHash`. */
const USER_SELECT = {
  id: true,
  username: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

interface UserRow {
  id: string;
  username: string;
  name: string;
  email: string | null;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

function toView(row: UserRow): UserView {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Require a concrete own-tenant; a null-tenant SuperAdmin can't manage "its" users here. */
function requireOwnTenant(ctx: { tenantId: string | null }): string {
  if (!ctx.tenantId) {
    throw new ForbiddenError(
      "SuperAdmin has no own tenant; use an explicit admin function to manage a tenant's users.",
    );
  }
  return ctx.tenantId;
}

/** List the caller's own-tenant users (Admin+, `user:manage`). Never returns hashes. */
export async function listTenantUsers(deps?: DalDeps): Promise<UserView[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "user:manage");
  requireOwnTenant(ctx);

  const rows = (await ctx.scoped().user.findMany({
    select: USER_SELECT,
    orderBy: { createdAt: "desc" },
  })) as unknown as UserRow[];
  return rows.map(toView);
}

/**
 * Create a user in the caller's tenant (Admin+, `user:manage`). The temp password
 * is argon2id-hashed; a duplicate username within the tenant → `ConflictError`.
 * Only ADMIN/STAFF/DEFAULT are assignable (the schema excludes SUPER_ADMIN).
 */
export async function createTenantUser(input: unknown, deps?: DalDeps): Promise<UserView> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "user:manage");
  requireOwnTenant(ctx);

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const { username, name, email, role, tempPassword } = parsed.data;

  // Unique within the tenant (@@unique([tenantId, username])) — scoped pins tenant.
  const clash = await ctx.scoped().user.findFirst({ where: { username }, select: { id: true } });
  if (clash) throw new ConflictError("That username is already taken in this tenant.");

  const passwordHash = await hashPassword(tempPassword);
  const created = (await ctx.scoped().user.create({
    data: {
      username,
      name,
      email: email ?? null,
      role: role as Role,
      passwordHash,
      isActive: true,
    },
    select: USER_SELECT,
  })) as unknown as UserRow;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "user.create",
    entityType: "User",
    entityId: created.id,
    diff: { username, role },
  });

  return toView(created);
}

/**
 * Update a user in the caller's tenant (Admin+, `user:manage`). A foreign-tenant
 * id resolves to `NotFoundError` (no cross-tenant oracle). Demoting or
 * deactivating the last active Admin is refused (lockout guard). Audited.
 */
export async function updateTenantUser(
  id: string,
  input: unknown,
  deps?: DalDeps,
): Promise<UserView> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "user:manage");
  requireOwnTenant(ctx);

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const patch = parsed.data;

  const current = (await ctx.scoped().user.findFirst({
    where: { id },
    select: { id: true, role: true, isActive: true },
  })) as { id: string; role: Role; isActive: boolean } | null;
  if (!current) throw new NotFoundError();

  // Lockout guard: if this edit would strip the tenant of its last active Admin
  // (by demotion or deactivation), refuse.
  const removesAdmin =
    current.role === "ADMIN" &&
    current.isActive &&
    ((patch.role !== undefined && patch.role !== "ADMIN") || patch.isActive === false);
  if (removesAdmin) {
    const activeAdmins = await ctx.scoped().user.count({
      where: { role: "ADMIN" as Role, isActive: true },
    });
    if (activeAdmins <= 1) {
      throw new ValidationError("Cannot remove the last active admin of the tenant.");
    }
  }

  const data: Record<string, unknown> = {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.email !== undefined ? { email: patch.email } : {}),
    ...(patch.role !== undefined ? { role: patch.role as Role } : {}),
    ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
  };

  // Tenant-scoped update: matches only a row in the caller's tenant.
  await ctx.scoped().user.updateMany({ where: { id }, data });
  const updated = (await ctx.scoped().user.findFirst({
    where: { id },
    select: USER_SELECT,
  })) as unknown as UserRow;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "user.update",
    entityType: "User",
    entityId: id,
    diff: { fields: Object.keys(data) },
  });

  return toView(updated);
}
