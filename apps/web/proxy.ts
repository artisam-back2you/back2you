import { NextResponse, type NextRequest } from "next/server";

/**
 * proxy.ts — Next.js 16 middleware (renamed from `middleware.ts` in 16.x).
 *
 * ⚠️  SECURITY BOUNDARY DISCLAIMER
 * This file is NOT the authorization boundary. It performs a COARSE,
 * UX-only redirect for unauthenticated visitors to protected route groups.
 * App Router middleware/proxy has had repeated auth-bypass CVEs
 * (segment-prefetch, dynamic-route param injection, i18n path bypass), so the
 * REAL check — session resolution, RBAC, and tenant scoping — MUST live in the
 * Data Access Layer on every read/write (see AGENT.md §3, SPEC §4).
 *
 * The presence of the session cookie here is treated only as a hint. It is
 * never trusted for its contents; the cookie value is not decoded or verified
 * in this file. Do not add authorization logic here.
 */

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? "b2y_session";

// Route-group prefixes that require an authenticated session (coarse UX gate).
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/inventory",
  "/claims",
  "/trackers",
  "/locations",
  "/reports",
  "/users",
  "/settings",
  "/admin",
];

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  const needsAuth = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!needsAuth) {
    return NextResponse.next();
  }

  // Coarse presence check only — NOT a validity check. The DAL re-verifies.
  const hasSessionHint = request.cookies.has(SESSION_COOKIE_NAME);
  if (hasSessionHint) {
    return NextResponse.next();
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // Skip Next internals, API routes, and static assets; API auth is enforced in
  // the route handlers / DAL, not here.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
