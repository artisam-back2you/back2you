import { NextResponse } from "next/server";

import { attachPhotoSchema } from "@/lib/schemas/item";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { attachItemPhoto, listItemPhotos } from "@/server/dal/item-photos";

/**
 * `/api/items/:id/photos` (SPEC §10.2) — Staff, tenant-scoped.
 *   GET  → list the item's photos (presigned urls).
 *   POST → attach a photo AFTER the client PUT its bytes via `/api/uploads/presign`
 *          (#6). The DAL re-verifies the object (magic bytes) and enqueues the
 *          embedding seam (#9). Audited.
 *
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params;
  try {
    const photos = await listItemPhotos(id);
    return NextResponse.json(ok(photos));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function POST(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id } = await ctx.params;

  const parsed = attachPhotoSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid photo.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const photo = await attachItemPhoto(id, parsed.data);
    return NextResponse.json(ok(photo), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
