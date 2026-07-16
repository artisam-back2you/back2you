import { NextResponse } from "next/server";

import { setTenantDisabledSchema } from "@/lib/schemas/admin";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { adminSetTenantDisabled } from "@/server/dal/admin/tenants";

/**
 * `POST /api/admin/tenants/:id/status` (SPEC §8.3, §10.6) — SuperAdmin enable /
 * disable (soft-delete via `disabledAt`) a tenant. SuperAdmin-only in the DAL;
 * same-origin (CSRF). `params` async (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }
  const { id } = await ctx.params;
  const parsed = setTenantDisabledSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid status.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(ok(await adminSetTenantDisabled(id, parsed.data.disabled)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
