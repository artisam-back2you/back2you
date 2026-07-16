import { NextResponse } from "next/server";

import { processClaimSchema } from "@/lib/schemas/claim";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { isClaimAction } from "@/lib/claim-status";
import { getClaim, processClaim } from "@/server/dal/claims";

/**
 * `/api/claims/:id` (SPEC §10.4) — STAFF.
 *   GET   → claim detail.
 *   PATCH → verify / approve / reject / collect (claim state machine enforced in
 *           the DAL; couples item status transactionally + audits). Same-origin.
 * `params` is async in Next 16 and must be awaited.
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params;
  try {
    return NextResponse.json(ok(await getClaim(id)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function PATCH(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id } = await ctx.params;
  const parsed = processClaimSchema.safeParse(await readJson(req));
  if (!parsed.success || !isClaimAction(parsed.data.action)) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid claim action.", {
        details: parsed.success ? undefined : parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const claim = await processClaim(id, parsed.data.action, { notes: parsed.data.notes });
    return NextResponse.json(ok(claim));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
