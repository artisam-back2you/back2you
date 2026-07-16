import { NextResponse, type NextRequest } from "next/server";

import { initiateClaimSchema } from "@/lib/schemas/claim";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { isClaimStatus } from "@/lib/claim-status";
import { getClientIp } from "@/server/auth/request";
import { initiateClaim, listClaims } from "@/server/dal/claims";
import { checkClaimRateLimit } from "@/server/rate-limit/claims";

/**
 * `/api/claims` (SPEC §10.4).
 *   POST — PUBLIC: a Default user initiates a claim on a matched item → returns a
 *          reference code. Tenant resolved from the request; rate-limited per IP.
 *   GET  — STAFF: the claim queue (filter by `?status=`). Auth + tenant scoping
 *          live in the DAL (`claim:process`).
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(fail(ErrorCode.VALIDATION, "Expected application/json."), {
      status: 415,
    });
  }

  const tenant = await resolveTenantFromRequest(request.nextUrl.searchParams.get("t"));
  if (!tenant) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tenant."), { status: 404 });
  }

  const gate = await checkClaimRateLimit({
    tenantId: tenant.id,
    ip: getClientIp(request.headers),
  });
  if (!gate.allowed) {
    return NextResponse.json(
      fail(ErrorCode.RATE_LIMITED, "Too many attempts. Please wait a moment."),
      { status: 429, headers: { "Retry-After": String(Math.ceil(gate.retryAfterMs / 1000)) } },
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(fail(ErrorCode.VALIDATION, "Invalid JSON body."), { status: 400 });
  }
  const parsed = initiateClaimSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid claim.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }

  try {
    const result = await initiateClaim({ tenantId: tenant.id, ...parsed.data });
    return NextResponse.json(ok(result), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const statusParam = request.nextUrl.searchParams.get("status");
  const status = statusParam && isClaimStatus(statusParam) ? statusParam : undefined;
  try {
    const claims = await listClaims({ status });
    return NextResponse.json(ok(claims));
  } catch (e) {
    const { status: code, body } = toErrorResponse(e);
    return NextResponse.json(body, { status: code });
  }
}
