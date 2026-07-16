import { NextResponse } from "next/server";

import { updateTenantSchema } from "@/lib/schemas/admin";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { adminGetTenant, adminUpdateTenant } from "@/server/dal/admin/tenants";

/**
 * `/api/admin/tenants/:id` (SPEC §8.3, §10.6) — SuperAdmin tenant configuration.
 *   GET   → tenant detail + usage counts.
 *   PATCH → configure display name / host / plan / feature flags.
 * SuperAdmin-only in the DAL. `params` async in Next 16 (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params;
  try {
    return NextResponse.json(ok(await adminGetTenant(id)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function PATCH(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }
  const { id } = await ctx.params;
  const parsed = updateTenantSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid update.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(ok(await adminUpdateTenant(id, parsed.data)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
