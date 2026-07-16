import { NextResponse } from "next/server";

import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { reportTrackerLost } from "@/server/dal/trackers";

/**
 * `POST /api/trackers/:code/report-lost` (SPEC §10.5) — the OWNER reports their
 * tracker lost. Ownership + state machine enforced in the DAL. Same-origin (CSRF).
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
  try {
    const tracker = await reportTrackerLost(code);
    return NextResponse.json(ok(tracker));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
