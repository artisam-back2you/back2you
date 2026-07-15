import "server-only";

/**
 * Session, password (argon2id), and RBAC policy (AGENT.md §5, SPEC §9).
 * Placeholder for the scaffold; the session store, login flow, and the central
 * `can(user, action, resource?)` policy module are implemented in the auth epic.
 */
export const AUTH_PLACEHOLDER = "auth-lands-in-later-issue" as const;
