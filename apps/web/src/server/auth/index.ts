import "server-only";

/**
 * Auth barrel (AGENT.md §5, SPEC §9).
 *
 * Session resolution (`getCurrentUser()`/`resolveCurrentUser()`), the RBAC
 * policy (`can()`), password hashing, session issuance/rotation/destruction,
 * credential authentication + the login flow, the self-profile projection, and
 * CSRF helpers.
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
export {
  hashPassword,
  verifyPassword,
  verifyDummyPassword,
  ARGON2_OPTIONS,
} from "./password";
export {
  createSession,
  refreshSession,
  rotateSession,
  destroySession,
  destroyAllUserSessions,
  generateSessionToken,
  setSessionCookie,
  clearSessionCookie,
  readSessionToken,
  SESSION_IDLE_TTL_MS,
  SESSION_ABSOLUTE_TTL_MS,
  type IssuedSession,
} from "./session";
export {
  authenticate,
  performLogin,
  type AuthenticatedUser,
  type LoginOutcome,
} from "./login";
export { getSessionProfile, type SessionProfile } from "./me";
export {
  isRequestSameOrigin,
  assertSameOriginRequest,
  generateCsrfToken,
  verifyDoubleSubmit,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
} from "./csrf";
