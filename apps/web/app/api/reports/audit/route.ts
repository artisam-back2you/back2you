import { NextResponse, type NextRequest } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { listAuditLog } from "@/server/dal/reports";

/**
 * `GET /api/reports/audit` (SPEC §12) — ADMIN (read-only). The tenant's audit
 * trail of privileged actions. Auth + `audit:read` + tenant scoping live in the
 * DAL. Optional `?action=` filter.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action") ?? undefined;
  try {
    return NextResponse.json(ok(await listAuditLog({ action })));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
