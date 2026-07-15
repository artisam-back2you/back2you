import { NextResponse } from "next/server";

import { env } from "@/lib/env";

/**
 * Liveness/readiness probe (SPEC §10.8). For the scaffold it reports process
 * liveness only; DB / Redis / storage dependency checks are added as those
 * services are wired in later issues.
 *
 * It reads from the validated, typed `env` module (never `process.env`
 * directly) — this both exercises the config layer and guarantees no secret is
 * ever echoed back (only the non-sensitive `NODE_ENV` is surfaced).
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    data: {
      status: "ok",
      service: "web",
      environment: env.NODE_ENV,
      time: new Date().toISOString(),
    },
    error: null,
    meta: null,
  });
}
