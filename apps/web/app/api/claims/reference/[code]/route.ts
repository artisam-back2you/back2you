import { NextResponse, type NextRequest } from "next/server";

import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { getClaimByReference } from "@/server/dal/claims";

/**
 * `GET /api/claims/reference/:code` (SPEC §8.1) — PUBLIC. Returns a claim's
 * confirmation + collection instructions by its reference code (the claimant's
 * secret handle). Reveals the collection location but NEVER the finder's
 * identity/contact. Tenant resolved from the request.
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  const { code } = await ctx.params;
  const tenant = await resolveTenantFromRequest(request.nextUrl.searchParams.get("t"));
  if (!tenant) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tenant."), { status: 404 });
  }
  try {
    const confirmation = await getClaimByReference(tenant.id, code.trim());
    return NextResponse.json(ok(confirmation));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
