import { NextResponse } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { claimsReport } from "@/server/dal/reports";

/**
 * `GET /api/reports/claims` (SPEC §10.6) — Staff. Claim throughput / return-rate
 * report. Auth + tenant scoping live in the DAL (`reports:view`).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(ok(await claimsReport()));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
