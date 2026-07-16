import { NextResponse, type NextRequest } from "next/server";

import { registerTrackerSchema } from "@/lib/schemas/tracker";
import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { getClientIp } from "@/server/auth/request";
import { registerTracker } from "@/server/dal/trackers";
import { checkTrackerRegisterRateLimit } from "@/server/rate-limit/trackers";

/**
 * `POST /api/trackers/:code/register` (SPEC §10.5) — an authenticated user claims
 * ownership of a tracker. Auth + own-tenant + state machine live in the DAL
 * (`tracker:register`). Same-origin (CSRF) + rate-limited per IP here (blunts
 * mass-registration against issued-but-unregistered codes). `params` async (§1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }

  const gate = await checkTrackerRegisterRateLimit({ ip: getClientIp(req.headers) });
  if (!gate.allowed) {
    return NextResponse.json(
      fail(ErrorCode.RATE_LIMITED, "Too many attempts. Please wait a moment."),
      { status: 429, headers: { "Retry-After": String(Math.ceil(gate.retryAfterMs / 1000)) } },
    );
  }

  const { code: raw } = await ctx.params;
  const code = normalizeTrackerCode(raw);
  if (!code) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tracker."), { status: 404 });
  }

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = registerTrackerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid registration.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }

  try {
    const tracker = await registerTracker(code, parsed.data);
    return NextResponse.json(ok(tracker), { status: 201 });
  } catch (e) {
    const { status, body: errBody } = toErrorResponse(e);
    return NextResponse.json(errBody, { status });
  }
}
