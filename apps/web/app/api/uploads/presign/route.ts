import { NextResponse } from "next/server";

import { presignItemPhotoUpload } from "@/server/dal/uploads";
import { presignRequestSchema } from "@/lib/uploads";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { isSameOrigin } from "@/lib/http";

/**
 * `POST /api/uploads/presign` (SPEC §10.2) — mint a short-lived presigned PUT for
 * an item photo. Staff+ only; authorized through the DAL (`photo:upload`), which
 * derives tenant/role from the session — never from the client.
 *
 * Security posture (AGENT.md §4 / §5):
 *   - Same-origin check first (this is a cookie-authenticated state-changing
 *     request — reject cross-site callers before doing any work).
 *   - Zod-validate the body: only `image/jpeg|png|webp` and size ≤ 10 MB;
 *     unknown fields rejected (`.strict()`). No filename/key is accepted.
 *   - The storage key is generated server-side and random; the client only
 *     learns where its bytes will land, and must still pass post-upload
 *     magic-byte verification before the object is usable.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  // CSRF defense: reject requests whose Origin isn't our own app (AGENT.md §5).
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Request body must be valid JSON."),
      { status: 400 },
    );
  }

  const parsed = presignRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid upload request.", {
        details: parsed.error.flatten(),
      }),
      { status: 400 },
    );
  }

  try {
    const presigned = await presignItemPhotoUpload(parsed.data);
    return NextResponse.json(
      ok({
        url: presigned.url,
        key: presigned.key,
        headers: presigned.headers,
        expiresIn: presigned.expiresIn,
      }),
      { status: 200 },
    );
  } catch (e) {
    const { status, body: errBody } = toErrorResponse(e);
    return NextResponse.json(errBody, { status });
  }
}
