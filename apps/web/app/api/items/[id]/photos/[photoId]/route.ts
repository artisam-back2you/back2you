import { NextResponse } from "next/server";

import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { removeItemPhoto, setPrimaryItemPhoto } from "@/server/dal/item-photos";

/**
 * `/api/items/:id/photos/:photoId` (SPEC §10.2) — Staff, tenant-scoped.
 *   DELETE → remove a photo (re-promotes another to primary if needed).
 *   PATCH  → promote this photo to primary.
 *
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; photoId: string }> };

export async function DELETE(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id, photoId } = await ctx.params;
  try {
    const result = await removeItemPhoto(id, photoId);
    return NextResponse.json(ok(result));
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

  const { id, photoId } = await ctx.params;
  try {
    const result = await setPrimaryItemPhoto(id, photoId);
    return NextResponse.json(ok(result));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
