import { NextResponse, type NextRequest } from "next/server";

import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { getCurrentUser } from "@/server/auth/context";
import { getMyMetaConfig, updateMyMetaConfig } from "@/server/dal/meta-config";

/**
 * `/api/settings/meta` (SPEC §10.7; issue #14) — Admin, own tenant.
 *   GET   → the caller's own (non-secret) Meta config: routing ids + booleans.
 *   PATCH → update routing ids / access tokens. Tokens are encrypted at rest in
 *           the DAL and NEVER returned. Same-origin (CSRF); authorization + the
 *           encryption gate live in the DAL.
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json(ok(await getMyMetaConfig()));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user?.tenantId) {
    return NextResponse.json(fail(ErrorCode.UNAUTHORIZED, "Authentication required."), { status: 401 });
  }
  try {
    const updated = await updateMyMetaConfig(user.tenantId, await readJson(req));
    return NextResponse.json(ok(updated));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
