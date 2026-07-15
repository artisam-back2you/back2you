import { NextResponse } from "next/server";

import { updateLocationSchema } from "@/lib/schemas/location";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { deleteLocation, updateLocation } from "@/server/dal/locations";

/**
 * `/api/locations/:id` (SPEC §10.6) — Staff, tenant-scoped.
 *   PATCH  → update a location (Zod-validated; audited).
 *   DELETE → remove a location (audited).
 *
 * A cross-tenant id resolves to `NotFoundError` in the DAL (no IDOR oracle).
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id } = await ctx.params;

  const parsed = updateLocationSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid location.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const location = await updateLocation(id, parsed.data);
    return NextResponse.json(ok(location));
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
    const result = await deleteLocation(id);
    return NextResponse.json(ok(result));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
