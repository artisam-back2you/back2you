import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * CSRF protection for cookie-authenticated, state-changing requests
 * (SPEC §10, AGENT.md §5). Two independent, reusable controls:
 *
 *  1. **Same-origin verification** (primary) — `isRequestSameOrigin()` inspects
 *     the `Origin` and `Sec-Fetch-Site` headers. A forged cross-site POST that
 *     rides the ambient session cookie is rejected because the browser stamps it
 *     `Sec-Fetch-Site: cross-site` and/or a foreign `Origin`.
 *  2. **Double-submit token** (defense-in-depth) — `generateCsrfToken()` /
 *     `verifyDoubleSubmit()` for routes that also want a token echoed from a
 *     non-HttpOnly cookie into a request header.
 *
 * Both cores are pure (header strings in, boolean out) so they unit-test without
 * a live request; `assertSameOriginRequest()` wires the live `Request`.
 */

export const CSRF_COOKIE_NAME = "b2y_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

/** Strip an optional `:port` from a host/authority (leaves bracketed IPv6). */
function stripPort(host: string): string {
  if (host.startsWith("[")) return host; // IPv6 literal
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

/** Parse the hostname out of an absolute origin (e.g. "https://a.b:443" → "a.b"). */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

export interface OriginCheckInput {
  /** `Origin` request header (absolute origin or null). */
  origin: string | null;
  /** `Host` request header (authority, may include port). */
  host: string | null;
  /** `Sec-Fetch-Site` request header (same-origin | same-site | cross-site | none). */
  secFetchSite: string | null;
  /** Extra absolute origins to accept (e.g. the configured APP_URL). */
  allowedOrigins?: string[];
}

/**
 * Decide whether a state-changing request is same-origin (i.e. NOT a CSRF).
 * Strict by construction — fail closed:
 *
 *   1. `Sec-Fetch-Site: cross-site` → reject outright (browser-attested cross-site).
 *   2. If an `Origin` is present, it is DECISIVE: its host must equal the request
 *      `Host` (covers per-tenant custom domains) or an allow-listed origin.
 *   3. No `Origin` at all → accept only a browser `Sec-Fetch-Site: same-origin`
 *      attestation; otherwise reject.
 */
export function isRequestSameOrigin(input: OriginCheckInput): boolean {
  const site = input.secFetchSite?.toLowerCase() ?? null;
  if (site === "cross-site") return false;

  if (input.origin) {
    const oHost = originHost(input.origin);
    if (!oHost) return false;
    if (input.host && oHost === stripPort(input.host)) return true;
    for (const allowed of input.allowedOrigins ?? []) {
      if (originHost(allowed) === oHost) return true;
    }
    return false; // Origin present but foreign → CSRF.
  }

  // No Origin header: trust only an explicit same-origin browser attestation.
  return site === "same-origin";
}

/** Mint a random, URL-safe double-submit CSRF token (32 bytes). */
export function generateCsrfToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Constant-time comparison of the CSRF cookie value against the header value.
 * Both must be present and equal. Length-mismatch and absence read as `false`.
 */
export function verifyDoubleSubmit(
  cookieToken: string | null | undefined,
  headerToken: string | null | undefined,
): boolean {
  if (!cookieToken || !headerToken) return false;
  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Live-request wrapper: read the relevant headers off a `Request` and verify
 * same-origin, allowing the configured `APP_URL` origin. Returns a boolean;
 * callers map `false` to a 403 with a generic message.
 */
export function assertSameOriginRequest(
  request: Request,
  allowedOrigins: string[] = [],
): boolean {
  return isRequestSameOrigin({
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    allowedOrigins,
  });
}
