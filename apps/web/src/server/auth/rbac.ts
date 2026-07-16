import "server-only";

import { Role } from "@/generated/prisma/enums";

import type { AuthUser } from "./context";

/**
 * Central Role-Based Access Control policy (AGENT.md §3, SPEC §2).
 *
 * `can(user, action, resource?)` is the SINGLE source of truth for role
 * permissions. No component, route handler, or DAL function may perform ad-hoc
 * role checks — they call `can()`. Tenant isolation is a SEPARATE, mandatory
 * control enforced by `scoped()` in the DAL; `can()` additionally applies a
 * defense-in-depth tenant-boundary check when a resource is supplied.
 *
 * Every action below maps to a row of the SPEC §2 permission matrix (or a
 * sub-action derived from the SPEC §10 API surface). Keep this in lockstep with
 * SPEC §2 — the table-driven RBAC test encodes the matrix independently and will
 * fail if this drifts.
 */

/** Every authorization-gated action in the system. Exhaustive by design. */
export type Action =
  // SPEC §2: CRUD tenants
  | "tenant:crud"
  // SPEC §2: Manage users / roles
  | "user:manage"
  // SPEC §2: Edit branding/settings
  | "branding:edit"
  // SPEC §2: Create/edit inventory items (+ §10 read/delete sub-actions)
  | "item:create"
  | "item:update"
  | "item:read"
  | "item:delete" // §10 DELETE /api/items/:id — Admin only (soft-delete/archive)
  // SPEC §2: Upload item photos
  | "photo:upload"
  // SPEC §2: Manage locations
  | "location:manage"
  // SPEC §2: Process/verify claims
  | "claim:process"
  // SPEC §2: Issue tracker batches
  | "tracker:issue"
  // SPEC §2: Register a tracker (ownership)
  | "tracker:register"
  // SPEC §7/§10.5: Link a found tracker to an inventory item — Staff+
  | "tracker:link"
  // SPEC §2: Search inventory
  | "search"
  // SPEC §2: Initiate a claim
  | "claim:initiate"
  // SPEC §2: View reports/audit
  | "reports:view"
  // SPEC §12: Read the audit trail — Admin only (read-only UI)
  | "audit:read";

const { SUPER_ADMIN, ADMIN, STAFF, DEFAULT } = Role;

/**
 * The permission matrix: action → the set of roles allowed to perform it.
 * Transcribed directly from SPEC §2. `satisfies` guarantees every `Action` has
 * an entry (a missing row is a compile error — fail closed by construction).
 */
const MATRIX: Record<Action, readonly Role[]> = {
  "tenant:crud": [SUPER_ADMIN],
  "user:manage": [SUPER_ADMIN, ADMIN],
  "branding:edit": [SUPER_ADMIN, ADMIN],
  "item:create": [SUPER_ADMIN, ADMIN, STAFF],
  "item:update": [SUPER_ADMIN, ADMIN, STAFF],
  "item:read": [SUPER_ADMIN, ADMIN, STAFF],
  "item:delete": [SUPER_ADMIN, ADMIN],
  "photo:upload": [SUPER_ADMIN, ADMIN, STAFF],
  "location:manage": [SUPER_ADMIN, ADMIN, STAFF],
  "claim:process": [SUPER_ADMIN, ADMIN, STAFF],
  "tracker:issue": [SUPER_ADMIN, ADMIN],
  "tracker:register": [SUPER_ADMIN, ADMIN, STAFF, DEFAULT],
  "tracker:link": [SUPER_ADMIN, ADMIN, STAFF],
  search: [SUPER_ADMIN, ADMIN, STAFF, DEFAULT],
  "claim:initiate": [SUPER_ADMIN, ADMIN, STAFF, DEFAULT],
  "reports:view": [SUPER_ADMIN, ADMIN, STAFF],
  "audit:read": [SUPER_ADMIN, ADMIN],
};

/** Optional resource context for the defense-in-depth tenant-boundary check. */
export interface ResourceRef {
  /** The tenant the resource belongs to (if tenant-scoped). */
  tenantId?: string | null;
}

/**
 * Returns `true` iff `user` may perform `action` (optionally on `resource`).
 *
 * Two independent gates, both must pass:
 *   1. Role capability — `user.role` is in the SPEC §2 allow-set for `action`.
 *   2. Tenant boundary  — if a `resource.tenantId` is given and the user is NOT
 *      a SuperAdmin, the resource must belong to the user's tenant. (SuperAdmin
 *      is global; tenant users are confined to their own tenant.)
 *
 * This never throws; callers convert `false` into a `ForbiddenError`.
 */
export function can(
  user: AuthUser,
  action: Action,
  resource?: ResourceRef,
): boolean {
  const allowed = MATRIX[action];
  if (!allowed || !allowed.includes(user.role)) return false;

  if (
    resource?.tenantId != null &&
    user.role !== SUPER_ADMIN &&
    user.tenantId !== resource.tenantId
  ) {
    return false;
  }

  return true;
}

/** Convenience guard: SuperAdmin is the only global (tenantId === null) role. */
export function isSuperAdmin(user: AuthUser): boolean {
  return user.role === SUPER_ADMIN;
}

/** All actions, for exhaustive iteration in tests/tooling. */
export const ALL_ACTIONS = Object.keys(MATRIX) as Action[];
