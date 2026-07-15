import { NextResponse } from "next/server";

/**
 * Liveness/readiness probe (SPEC §10.8). For the scaffold it reports process
 * liveness only; DB / Redis / storage dependency checks are added as those
 * services are wired in later issues.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    data: {
      status: "ok",
      service: "web",
      time: new Date().toISOString(),
    },
    error: null,
    meta: null,
  });
}
