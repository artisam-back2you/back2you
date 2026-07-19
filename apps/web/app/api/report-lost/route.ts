import { NextResponse, type NextRequest } from "next/server";

import { createLostReportSchema } from "@/lib/schemas/lost-report";
import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { getClientIp } from "@/server/auth/request";
import { createLostReport } from "@/server/dal/lost-reports";
import { checkSearchRateLimit } from "@/server/rate-limit/search";

/**
 * `POST /api/report-lost` (SPEC §8.1; issue #46) — PUBLIC: a visitor registers a
 * lost item to be notified when a matching found item is logged. Tenant resolved
 * from the request (host / `?t=slug`). Same-origin (CSRF) + rate-limited per
 * tenant+IP (a write that upserts a guest + embeds). Authorization/scoping is in
 * the DAL, which takes the explicit tenant id.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }

  const slug = request.nextUrl.searchParams.get("t");
  const tenant = await resolveTenantFromRequest(slug);
  if (!tenant) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tenant."), { status: 404 });
  }

  const gate = await checkSearchRateLimit({ tenantId: tenant.id, ip: getClientIp(request.headers) });
  if (!gate.allowed) {
    return NextResponse.json(fail(ErrorCode.RATE_LIMITED, "Too many requests. Please slow down."), {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(gate.retryAfterMs / 1000)) },
    });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(fail(ErrorCode.VALIDATION, "Invalid JSON body."), { status: 400 });
  }
  const parsed = createLostReportSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid report.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(ok(await createLostReport(tenant.id, parsed.data)), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
