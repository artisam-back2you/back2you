import { NextResponse } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { adminSystemInfo } from "@/server/dal/admin/system";

/**
 * `GET /api/admin/system` (SPEC §8.3, §10.6) — SuperAdmin platform config +
 * health (non-sensitive: embedding model/dim, integration booleans, rollup
 * counts). SuperAdmin-only in the DAL.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(ok(await adminSystemInfo()));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
