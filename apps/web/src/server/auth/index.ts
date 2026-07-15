import "server-only";

/**
 * Auth barrel (AGENT.md §5, SPEC §9).
 *
 * Session resolution (`getCurrentUser()` / `resolveCurrentUser()`) and the
 * central RBAC policy (`can()`) live here. Password hashing + login/session
 * issuance land with the auth epic (issue #5); this module already exposes the
 * resolution + policy seams the DAL depends on.
 */

export {
  getCurrentUser,
  resolveCurrentUser,
  hashSessionToken,
  type AuthUser,
} from "./context";
export {
  can,
  isSuperAdmin,
  ALL_ACTIONS,
  type Action,
  type ResourceRef,
} from "./rbac";
