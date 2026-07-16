import { NextResponse } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { listTenantTrackers } from "@/server/dal/trackers";

/**
 * `GET /api/trackers` (SPEC §10.5) — Staff: every tracker in the caller's tenant
 * (the management/link grid). Auth + tenant scoping live in the DAL (`tracker:link`).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const trackers = await listTenantTrackers();
    return NextResponse.json(ok(trackers));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
