import "server-only";

/**
 * Data Access Layer — the security spine (AGENT.md §3, SPEC §4).
 *
 * ALL database access flows through this layer. Every DAL function must:
 *   1. resolve the session (`getCurrentUser()`),
 *   2. authorize the action against the central RBAC policy (`can(...)`),
 *   3. inject `tenantId` into the query (tenant isolation is mandatory).
 *
 * UI, route handlers, and server actions call DAL functions — never Prisma
 * directly. Real DAL functions arrive with the data/auth epics.
 */
export const DAL_PLACEHOLDER = "dal-functions-land-in-later-issues" as const;
