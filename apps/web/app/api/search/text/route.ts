import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { ErrorCode, fail, ok } from "@/lib/response";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { getClientIp } from "@/server/auth/request";
import { searchByText } from "@/server/dal/search";
import { checkSearchRateLimit } from "@/server/rate-limit/search";

/**
 * `POST /api/search/text` (SPEC §10.3) — PUBLIC hybrid text search for Default
 * users. Tenant is resolved from the request (host / `?t=slug`); results are the
 * server-computed MASKED projection only (SPEC §6). Rate-limited per tenant+IP.
 */
export const dynamic = "force-dynamic";

const bodySchema = z.object({ q: z.string().trim().min(1).max(160) }).strict();

export async function POST(request: NextRequest): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Expected application/json."),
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

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(fail(ErrorCode.VALIDATION, "Invalid JSON body."), {
      status: 400,
    });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid search query.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  const result = await searchByText({ tenantId: tenant.id, text: parsed.data.q });
  return NextResponse.json(ok(result.matches, { degraded: result.degraded }));
}
