import "server-only";

/**
 * Data Access Layer — the security spine (AGENT.md §3, SPEC §4).
 *
 * ALL database access flows through this layer. Every DAL function must:
 *   1. resolve the session (`requireContext()` → `getCurrentUser()`),
 *   2. authorize the action against the central RBAC policy (`requireCan()`),
 *   3. inject `tenantId` into the query via `scoped()` (tenant isolation).
 *
 * UI, route handlers, and server actions call DAL functions — never Prisma
 * directly. SuperAdmin cross-tenant access is confined to the explicit `admin`
 * module.
 */

export {
  requireContext,
  requireCan,
  type DalContext,
  type DalDeps,
} from "./context";
export { scoped, type ScopedClient, type ScopeContext } from "./scoped";
export { writeAudit, type AuditEvent } from "./audit";
export {
  DalError,
  DalErrorCode,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  ConflictError,
  TenantScopeError,
} from "./errors";

export * as items from "./items";
export * as itemPhotos from "./item-photos";
export * as locations from "./locations";
export * as admin from "./admin";
