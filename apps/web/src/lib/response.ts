/**
 * Standard API response envelope (SPEC §10).
 *
 * Every Route Handler / public JSON surface returns `{ data, error, meta }`.
 * Errors expose a stable `code` + a safe `message` only — internal details
 * (stack traces, DB errors, secrets) are NEVER serialised to the client
 * (AGENT.md §0.4, §6). This module is isomorphic (no server-only imports) so it
 * can also type client-side fetch results.
 */

/** Stable, client-safe error codes. Mirrors DalErrorCode plus transport-level codes. */
export const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION: "VALIDATION",
  TENANT_SCOPE: "TENANT_SCOPE",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiError {
  code: ErrorCode;
  message: string;
  /** Optional, non-sensitive field-level details (e.g. Zod issues). Never secrets. */
  details?: unknown;
}

export interface ApiMeta {
  [key: string]: unknown;
}

export interface ApiResponse<T> {
  data: T | null;
  error: ApiError | null;
  meta?: ApiMeta;
}

/** Success envelope. */
export function ok<T>(data: T, meta?: ApiMeta): ApiResponse<T> {
  return meta ? { data, error: null, meta } : { data, error: null };
}

/** Error envelope. `message` must already be safe to expose. */
export function fail(
  code: ErrorCode,
  message: string,
  opts?: { details?: unknown; meta?: ApiMeta },
): ApiResponse<never> {
  const error: ApiError = { code, message };
  if (opts?.details !== undefined) error.details = opts.details;
  return opts?.meta
    ? { data: null, error, meta: opts.meta }
    : { data: null, error };
}

/**
 * Shape of a DAL error as seen from the isomorphic layer. We deliberately
 * duck-type instead of importing the server-only `DalError` class so this module
 * stays client-safe.
 */
interface DalErrorLike {
  code: ErrorCode;
  httpStatus: number;
  message: string;
}

function isDalErrorLike(e: unknown): e is DalErrorLike {
  if (typeof e !== "object" || e === null) return false;
  const maybe = e as Record<string, unknown>;
  return (
    typeof maybe.code === "string" &&
    typeof maybe.httpStatus === "number" &&
    typeof maybe.message === "string" &&
    (Object.values(ErrorCode) as string[]).includes(maybe.code)
  );
}

/**
 * Map any thrown value to a safe `{ response, status }` pair.
 *
 * - Known DAL errors keep their stable code + (safe) message + HTTP status.
 * - Anything else collapses to a generic INTERNAL 500 with NO detail leakage.
 *   (Log the original server-side; never serialise it.)
 */
export function toErrorResponse(e: unknown): {
  status: number;
  body: ApiResponse<never>;
} {
  if (isDalErrorLike(e)) {
    // TENANT_SCOPE is a server programming error — do not reveal its intent.
    const isProgrammer = e.code === ErrorCode.TENANT_SCOPE;
    return {
      status: e.httpStatus,
      body: fail(
        isProgrammer ? ErrorCode.INTERNAL : e.code,
        isProgrammer ? "An unexpected error occurred." : e.message,
      ),
    };
  }
  return {
    status: 500,
    body: fail(ErrorCode.INTERNAL, "An unexpected error occurred."),
  };
}
