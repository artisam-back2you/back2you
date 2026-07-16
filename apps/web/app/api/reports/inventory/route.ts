import { NextResponse } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { inventoryReport } from "@/server/dal/reports";

/**
 * `GET /api/reports/inventory` (SPEC §10.6) — Staff. Inventory health report
 * (counts by status/category/location, aging, returned-today). Auth + tenant
 * scoping live in the DAL (`reports:view`).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(ok(await inventoryReport()));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
