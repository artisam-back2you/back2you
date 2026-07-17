import { NextResponse } from "next/server";

import { checkReadiness } from "@/server/services/health";

/**
 * Readiness probe (SPEC §10.8, issue #21) — Railway's `healthcheckPath`.
 *
 * Verifies the app can actually serve: DB, Redis, and object storage are all
 * reachable. Returns 200 `{ status: "ok", checks }` when every dependency
 * responds, or 503 `{ status: "degraded", checks }` otherwise — so Railway only
 * cuts traffic over to a release that is genuinely ready (zero-downtime). The
 * response exposes only check names + ok/latency + a safe error category — never
 * a secret or connection string. Liveness (process-up only) is `/api/health/live`.
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const result = await checkReadiness();
  return NextResponse.json(
    {
      data: {
        status: result.ok ? "ok" : "degraded",
        service: "web",
        checks: result.checks,
        time: new Date().toISOString(),
      },
      error: null,
      meta: null,
    },
    { status: result.ok ? 200 : 503 },
  );
}
