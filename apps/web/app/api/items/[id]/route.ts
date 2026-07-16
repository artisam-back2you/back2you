import { NextResponse } from "next/server";

import { updateItemSchema } from "@/lib/schemas/item";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { archiveItem, getItem, updateItem } from "@/server/dal/items";
import { listItemPhotos } from "@/server/dal/item-photos";

/**
 * `/api/items/:id` (SPEC §10.2) — Staff (GET/PATCH), Admin (DELETE).
 *   GET    → item detail + its photos (presigned urls).
 *   PATCH  → update fields / status transition (state machine enforced in DAL).
 *   DELETE → soft-delete/archive (ADMIN-only via `item:delete`).
 *
 * A cross-tenant id resolves to `NotFoundError` in the DAL (no IDOR oracle).
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params;
  try {
    const [item, photos] = await Promise.all([
      getItem(id),
      listItemPhotos(id),
    ]);
    return NextResponse.json(ok({ item, photos }));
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

  const parsed = updateItemSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid update.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const item = await updateItem(id, parsed.data);
    return NextResponse.json(ok(item));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function DELETE(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id } = await ctx.params;
  try {
    const item = await archiveItem(id);
    return NextResponse.json(ok(item));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
