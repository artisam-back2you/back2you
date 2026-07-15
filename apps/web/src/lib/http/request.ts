/**
 * Small request helpers for route handlers (isomorphic — no server-only deps).
 */

/**
 * Same-origin check for cookie-authenticated state-changing requests
 * (AGENT.md §5 CSRF). When an `Origin` header is present (any browser-initiated
 * cross-site request carries one), its host must match the request's `Host`.
 * A missing `Origin` (e.g. same-origin server-to-server) passes here; the real
 * authorization still runs in the DAL (fail-closed session + RBAC).
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const host = req.headers.get("host");
    return host != null && originHost === host;
  } catch {
    return false;
  }
}

/** Parse a JSON body, returning `undefined` on empty/invalid JSON (never throws). */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}
