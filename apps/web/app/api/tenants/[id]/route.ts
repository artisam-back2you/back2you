import { NextResponse } from "next/server";

import { updateBrandingSchema } from "@/lib/schemas/tenant";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { getMyTenantBranding, updateMyTenantBranding } from "@/server/dal/tenants";

/**
 * `/api/tenants/:id` (SPEC §8.2 `/settings`, §17.7; issue #15) — Admin, own tenant.
 *   GET   → the caller's own tenant branding.
 *   PATCH → update branding (colors/logo/name/font). The DAL enforces
 *           own-tenant-only, the WCAG-AA contrast gate, audit, and cache
 *           invalidation; a foreign `:id` resolves to 404 (no cross-tenant oracle).
 *
 * Authorization + tenant isolation live in the DAL (AGENT.md §3); this handler
 * only enforces same-origin on the mutation (CSRF, §5), does a first-pass Zod
 * validation, and maps thrown DAL errors onto the `{ data, error, meta }`
 * envelope. A contrast rejection surfaces as the DAL's `VALIDATION` message.
 * `params` is async in Next 16 and must be awaited (AGENT.md §1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteContext) {
  await ctx.params; // path id present but the DAL pins to the session tenant
  try {
    const branding = await getMyTenantBranding();
    return NextResponse.json(ok(branding));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function PATCH(req: Request, ctx: RouteContext) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const { id } = await ctx.params;

  const parsed = updateBrandingSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid branding update.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const branding = await updateMyTenantBranding(id, parsed.data);
    return NextResponse.json(ok(branding));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
