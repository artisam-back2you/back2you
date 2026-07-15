import { NextResponse, type NextRequest } from "next/server";

import {
  assertSameOriginRequest,
  performLogin,
  setSessionCookie,
} from "@/server/auth";
import { allowedOrigins, getClientIp, LoginSchema } from "@/server/auth/request";
import { prisma } from "@/server/db";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { ErrorCode, fail, ok } from "@/lib/response";

/**
 * POST /api/auth/login (SPEC §10.1, §9).
 *
 * Public. Zod-validated. CSRF-guarded (same-origin). Rate-limited (per-IP +
 * per-username lockout). Verifies argon2id and issues an opaque session cookie.
 * On ANY credential failure it returns a single GENERIC error (no user
 * enumeration). This is a pre-session boundary, so — like the resolver and the
 * seed — it legitimately touches Prisma directly to authenticate.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Enforce JSON (blocks simple-form CSRF and content-type confusion).
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Expected application/json."),
      { status: 415 },
    );
  }

  // 2. CSRF: same-origin check for this cookie-setting request.
  if (!assertSameOriginRequest(request, allowedOrigins())) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Request origin not allowed."),
      { status: 403 },
    );
  }

  // 3. Parse + validate the body.
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid JSON body."),
      { status: 400 },
    );
  }
  const parsed = LoginSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid credentials format.", {
        details: parsed.error.flatten().fieldErrors,
      }),
      { status: 400 },
    );
  }

  // 4. Resolve tenant scope (host / ?t); null → global SuperAdmin scope.
  const tenantSlug = request.nextUrl.searchParams.get("t");
  const tenant = await resolveTenantFromRequest(tenantSlug);

  // 5. Run the login flow.
  const outcome = await performLogin(
    {
      username: parsed.data.username,
      password: parsed.data.password,
      tenantId: tenant?.id ?? null,
      ip: getClientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
    },
    prisma,
  );

  if (!outcome.ok) {
    if (outcome.kind === "rate_limited") {
      return NextResponse.json(
        fail(
          ErrorCode.RATE_LIMITED,
          "Too many attempts. Please wait a few minutes and try again.",
        ),
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(outcome.retryAfterMs / 1000)),
          },
        },
      );
    }
    // Generic — identical for unknown user and wrong password (no enumeration).
    return NextResponse.json(
      fail(ErrorCode.UNAUTHORIZED, "Invalid username or password."),
      { status: 401 },
    );
  }

  // 6. Set the session cookie and return the self-profile.
  await setSessionCookie(outcome.session.token, outcome.session.expiresAt);
  return NextResponse.json(ok(outcome.profile), { status: 200 });
}
