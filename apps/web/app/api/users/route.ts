import { NextResponse } from "next/server";

import { createUserSchema } from "@/lib/schemas/user";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { createTenantUser, listTenantUsers } from "@/server/dal/users";

/**
 * `/api/users` (SPEC §10.6) — tenant user management, Admin, own tenant.
 *   GET  → list the caller's tenant users (no password hashes).
 *   POST → create a user (assign role, set a temp password).
 *
 * Authorization + tenant isolation live in the DAL (`user:manage`, AGENT.md §3);
 * this handler enforces same-origin on the mutation (CSRF, §5), does a first-pass
 * Zod validation, and maps DAL errors onto the `{ data, error, meta }` envelope.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(ok(await listTenantUsers()));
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

  const parsed = createUserSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid user.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(ok(await createTenantUser(parsed.data)), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
