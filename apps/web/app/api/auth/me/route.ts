import { NextResponse } from "next/server";

import {
  getCurrentUser,
  getSessionProfile,
  readSessionToken,
  refreshSession,
} from "@/server/auth";
import { prisma } from "@/server/db";
import { ErrorCode, fail, ok } from "@/lib/response";

/**
 * GET /api/auth/me (SPEC §10.1).
 *
 * Returns the current user + role + tenant, derived ENTIRELY from the server
 * session (never client input). Fails closed with 401 when unauthenticated.
 * Doubles as the sliding-expiry touch point: an authenticated read slides the
 * idle window forward (capped by the absolute lifetime).
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      fail(ErrorCode.UNAUTHORIZED, "Authentication required."),
      { status: 401 },
    );
  }

  // Sliding expiry: activity extends the idle window (best-effort, non-fatal).
  const token = await readSessionToken();
  if (token) {
    await refreshSession(token, { prisma }).catch(() => {
      /* refresh is best-effort; never block the read */
    });
  }

  const profile = await getSessionProfile(user.userId, prisma);
  if (!profile) {
    // Session resolved but the user vanished — fail closed.
    return NextResponse.json(
      fail(ErrorCode.UNAUTHORIZED, "Authentication required."),
      { status: 401 },
    );
  }

  return NextResponse.json(ok(profile), { status: 200 });
}
