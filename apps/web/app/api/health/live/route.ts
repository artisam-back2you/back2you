import { NextResponse } from "next/server";

import { env } from "@/lib/env";

/**
 * Liveness probe (SPEC §10.8, issue #21). Process-up only — NO dependency
 * checks, so a transient DB/Redis blip never triggers a container restart (that
 * is readiness's job at `/api/health`). Cheap + always 200 while the server
 * responds. Surfaces only the non-sensitive `NODE_ENV`.
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  return NextResponse.json({
    data: { status: "ok", service: "web", environment: env.NODE_ENV, time: new Date().toISOString() },
    error: null,
    meta: null,
  });
}
