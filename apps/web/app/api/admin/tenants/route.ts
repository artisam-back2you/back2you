import { NextResponse } from "next/server";

import { createTenantSchema } from "@/lib/schemas/admin";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { adminCreateTenant, adminListTenants } from "@/server/dal/admin/tenants";

/**
 * `/api/admin/tenants` (SPEC §8.3, §10.6) — SuperAdmin cross-tenant provisioning.
 *   GET  → list every tenant on the platform.
 *   POST → provision a new tenant.
 * Authorization (SuperAdmin-only) lives in the admin DAL (AGENT.md §3); this
 * handler enforces same-origin (CSRF) + first-pass Zod and maps DAL errors.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(ok(await adminListTenants()));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }
  const parsed = createTenantSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid tenant.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(ok(await adminCreateTenant(parsed.data)), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
