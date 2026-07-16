import { NextResponse } from "next/server";

import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { getPublicTracker } from "@/server/dal/trackers";

/**
 * `GET /api/trackers/:code` (SPEC §10.5) — PUBLIC status resolution for the
 * `/t/{code}` landing. Returns ONLY a masked projection (status + registered +
 * tenant name) — never the owner, item, or contact (SPEC §7 brokering).
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  const { code: raw } = await ctx.params;
  const code = normalizeTrackerCode(raw);
  if (!code) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tracker."), { status: 404 });
  }
  try {
    const tracker = await getPublicTracker(code);
    if (!tracker) {
      return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tracker."), { status: 404 });
    }
    return NextResponse.json(ok(tracker));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
