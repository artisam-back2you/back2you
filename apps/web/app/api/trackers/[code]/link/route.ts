import { NextResponse } from "next/server";

import { linkTrackerSchema } from "@/lib/schemas/tracker";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { linkTrackerToItem } from "@/server/dal/trackers";

/**
 * `POST /api/trackers/:code/link` (SPEC §7, §10.5) — Staff link a found tracker to
 * an inventory item; the DAL records `linkedItemId` and notifies the OWNER
 * (best-effort, PII-free). Auth + RBAC (`tracker:link`) + tenant scoping in the
 * DAL. Same-origin (CSRF). `params` async (§1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

export async function POST(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }
  const { code: raw } = await ctx.params;
  const code = normalizeTrackerCode(raw);
  if (!code) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tracker."), { status: 404 });
  }
  const parsed = linkTrackerSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid link.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    const tracker = await linkTrackerToItem(code, parsed.data);
    return NextResponse.json(ok(tracker));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
