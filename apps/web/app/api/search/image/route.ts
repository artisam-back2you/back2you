import { NextResponse, type NextRequest } from "next/server";

import { ErrorCode, fail, ok } from "@/lib/response";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { MAX_UPLOAD_BYTES, isAllowedImageType } from "@/lib/uploads";
import { getClientIp } from "@/server/auth/request";
import { searchByImage } from "@/server/dal/search";
import { detectImageType } from "@/server/services/file-validation";
import { checkSearchRateLimit } from "@/server/rate-limit/search";

/**
 * `POST /api/search/image` (SPEC §10.3) — PUBLIC reverse-image search for Default
 * users. The query image is sent as the raw request body with its `Content-Type`
 * header; it is validated (allow-list + magic bytes), embedded as a `query`
 * vector, and KNN-matched. Results are the MASKED projection only (SPEC §6). The
 * query image is NEVER stored (AGENT.md §7). Rate-limited per tenant+IP.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const contentType = (request.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!isAllowedImageType(contentType)) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Send a JPEG, PNG, or WebP image body."),
      { status: 415 },
    );
  }

  const slug = request.nextUrl.searchParams.get("t");
  const tenant = await resolveTenantFromRequest(slug);
  if (!tenant) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tenant."), {
      status: 404,
    });
  }

  const gate = await checkSearchRateLimit({
    tenantId: tenant.id,
    ip: getClientIp(request.headers),
  });
  if (!gate.allowed) {
    return NextResponse.json(
      fail(ErrorCode.RATE_LIMITED, "Too many searches. Please slow down."),
      {
        status: 429,
        headers: { "Retry-After": String(Math.ceil(gate.retryAfterMs / 1000)) },
      },
    );
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Empty image body."),
      { status: 400 },
    );
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Image exceeds the 10 MB limit."),
      { status: 413 },
    );
  }
  // Magic-byte check: the real type must be an allowed image AND match the
  // declared content-type (defends against a spoofed body).
  const detected = detectImageType(bytes);
  if (detected === null || detected !== contentType) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Body is not a valid image of the declared type."),
      { status: 400 },
    );
  }

  const result = await searchByImage({
    tenantId: tenant.id,
    bytes,
    contentType,
  });
  return NextResponse.json(ok(result.matches, { degraded: result.degraded }));
}
