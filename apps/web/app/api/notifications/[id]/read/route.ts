import { NextResponse } from "next/server";

import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { markNotificationRead } from "@/server/dal/notifications";

/**
 * `POST /api/notifications/:id/read` — mark ONE of the caller's own
 * notifications read. Same-origin (CSRF); self-scoped in the DAL.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }
  const { id } = await ctx.params;
  try {
    await markNotificationRead(id);
    return NextResponse.json(ok({ id }));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
