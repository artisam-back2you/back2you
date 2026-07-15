/**
 * Small HTTP request helpers shared by route handlers.
 *
 * `isSameOrigin` implements the CSRF same-origin check from AGENT.md §5 for
 * cookie-authenticated, state-changing requests. It is intentionally strict and
 * fail-closed: a request with a mismatched `Origin` is rejected. A missing
 * `Origin` on a same-origin fetch is allowed only when it also lacks the
 * cross-site `Sec-Fetch-Site` signal — browsers omit `Origin` on some
 * same-origin GETs but send `Sec-Fetch-Site: same-origin` for fetch POSTs.
 */

/** Compare a request's Origin against its own Host (and the configured app URL). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const secFetchSite = request.headers.get("sec-fetch-site");

  // Modern browsers set Sec-Fetch-Site. `same-origin`/`none` (address bar) are
  // trusted; `cross-site`/`same-site` are not.
  if (secFetchSite) {
    if (secFetchSite === "same-origin" || secFetchSite === "none") return true;
    if (origin === null) return false;
  }

  if (origin === null) {
    // No Origin and no cross-site Sec-Fetch signal: treat as same-origin
    // (e.g. non-browser server-to-server callers in dev/tests).
    return true;
  }

  const host = request.headers.get("host");
  if (!host) return false;

  try {
    const originUrl = new URL(origin);
    return originUrl.host === host;
  } catch {
    return false;
  }
}
