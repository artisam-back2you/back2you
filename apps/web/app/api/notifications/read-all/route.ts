import { NextResponse } from "next/server";

import { isSameOrigin } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { markAllNotificationsRead } from "@/server/dal/notifications";

/**
 * `POST /api/notifications/read-all` — mark all of the caller's own in-app
 * notifications read. Same-origin (CSRF); self-scoped in the DAL.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }
  try {
    const count = await markAllNotificationsRead();
    return NextResponse.json(ok({ count }));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
