import { NextResponse } from "next/server";

import { updateUserSchema } from "@/lib/schemas/user";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { updateTenantUser } from "@/server/dal/users";

/**
 * `PATCH /api/users/:id` (SPEC §10.6) — update a tenant user's role / name /
 * email or deactivate them. Admin, own tenant; a foreign id resolves to 404 in
 * the DAL (no cross-tenant oracle). Same-origin (CSRF) here; authorization,
 * tenant scoping, and the last-admin lockout guard live in the DAL.
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }

  const { id } = await ctx.params;

  const parsed = updateUserSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid update.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(ok(await updateTenantUser(id, parsed.data)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
