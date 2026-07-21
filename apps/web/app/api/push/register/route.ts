import { NextResponse } from "next/server";

import { isSameOrigin } from "@/lib/http/request";
import {
  registerPushTokenSchema,
  revokePushTokenSchema,
} from "@/lib/schemas/push-token";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { registerPushToken, revokePushToken } from "@/server/dal/push-tokens";

/**
 * `POST /api/push/register` — register the CALLER's device push token;
 * `DELETE /api/push/register` — revoke one of the caller's own tokens
 * (issue #51). Session-gated + strictly self-scoped in the DAL (the user id
 * comes from the session, never the body); same-origin (CSRF) on both
 * mutations; Zod first-pass. The token is never echoed back.
 */
export const dynamic = "force-dynamic";

async function parseJson(req: Request): Promise<unknown | null> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }
  const raw = await parseJson(req);
  const parsed = registerPushTokenSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid registration.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(ok(await registerPushToken(parsed.data)), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function DELETE(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }
  const raw = await parseJson(req);
  const parsed = revokePushTokenSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid revocation.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(ok(await revokePushToken(parsed.data)));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
