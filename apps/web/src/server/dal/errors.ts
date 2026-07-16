import "server-only";

/**
 * DAL error taxonomy (AGENT.md §0.4 "fail closed, log safely", §9).
 *
 * These are the ONLY errors the Data Access Layer throws for authz/tenant/lookup
 * failures. Each carries a stable, safe `code` and an HTTP status so route
 * handlers / server actions can map them to the response envelope
 * (`src/lib/response.ts`) without leaking internals.
 *
 * Rule: user-facing messages are generic; detailed context stays in server logs.
 */

/** Stable, client-safe error codes. Never renumber — clients may switch on these. */
export const DalErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION: "VALIDATION",
  /** Programming error: a tenant-scoped query was attempted without a concrete tenant. */
  TENANT_SCOPE: "TENANT_SCOPE",
  CONFLICT: "CONFLICT",
  INTERNAL: "INTERNAL",
} as const;

export type DalErrorCode = (typeof DalErrorCode)[keyof typeof DalErrorCode];

export class DalError extends Error {
  readonly code: DalErrorCode;
  readonly httpStatus: number;

  constructor(code: DalErrorCode, httpStatus: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = httpStatus;
    // Restore prototype chain for instanceof across transpile targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** No resolvable session — the request is unauthenticated. Fail closed. */
export class UnauthorizedError extends DalError {
  constructor(message = "Authentication required.") {
    super(DalErrorCode.UNAUTHORIZED, 401, message);
  }
}

/** Authenticated but not permitted for this action/resource (RBAC or tenant boundary). */
export class ForbiddenError extends DalError {
  constructor(message = "You do not have permission to perform this action.") {
    super(DalErrorCode.FORBIDDEN, 403, message);
  }
}

/**
 * Resource does not exist *within the caller's tenant scope*. We return 404 (not
 * 403) for cross-tenant lookups so tenant A cannot even confirm the existence of
 * tenant B's rows (avoids an IDOR oracle — AGENT.md §10 security tests).
 */
export class NotFoundError extends DalError {
  constructor(message = "Resource not found.") {
    super(DalErrorCode.NOT_FOUND, 404, message);
  }
}

/** Input failed validation at a DAL boundary. */
export class ValidationError extends DalError {
  constructor(message = "Invalid input.") {
    super(DalErrorCode.VALIDATION, 400, message);
  }
}

/**
 * The request is well-formed and authorized, but conflicts with the resource's
 * current state — e.g. an illegal item status transition (SPEC §5.1 state
 * machine). Distinct from validation (400): the input is valid in isolation, it
 * just isn't allowed from the current state. Maps to HTTP 409.
 */
export class ConflictError extends DalError {
  constructor(message = "The request conflicts with the current state.") {
    super(DalErrorCode.CONFLICT, 409, message);
  }
}

/**
 * A tenant-scoped DAL path was invoked without a concrete `tenantId` (e.g. a
 * SuperAdmin whose `tenantId` is null used `scoped()` instead of an explicit
 * admin function). This is a programming error, not a user error — it must never
 * degrade into an unscoped query. Fail loud, fail closed.
 */
export class TenantScopeError extends DalError {
  constructor(
    message = "Tenant-scoped access requires a concrete tenantId; SuperAdmin must use an explicit admin function.",
  ) {
    super(DalErrorCode.TENANT_SCOPE, 500, message);
  }
}
