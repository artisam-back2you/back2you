import { NextResponse, type NextRequest } from "next/server";

import {
  assertSameOriginRequest,
  clearSessionCookie,
  destroySession,
  readSessionToken,
} from "@/server/auth";
import { allowedOrigins } from "@/server/auth/request";
import { prisma } from "@/server/db";
import { ErrorCode, fail, ok } from "@/lib/response";

/**
 * POST /api/auth/logout (SPEC §10.1, §9).
 *
 * Destroys the server-side session ROW (not just the cookie) so the token is
 * dead everywhere, then clears the cookie. CSRF-guarded (same-origin) because it
 * is a cookie-authenticated state change. Idempotent: no session → still 200.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!assertSameOriginRequest(request, allowedOrigins())) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Request origin not allowed."),
      { status: 403 },
    );
  }

  const token = await readSessionToken();
  if (token) {
    // Delete the row first (server-side invalidation), then drop the cookie.
    await destroySession(token, { prisma });
  }
  await clearSessionCookie();

  return NextResponse.json(ok({ loggedOut: true }), { status: 200 });
}
