import { NextResponse } from "next/server";

import { createLocationSchema } from "@/lib/schemas/location";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { createLocation, listLocations } from "@/server/dal/locations";

/**
 * `/api/locations` (SPEC §10.6) — Staff, tenant-scoped.
 *   GET  → list the caller's tenant locations.
 *   POST → create a location (Zod-validated; mutation is audited in the DAL).
 *
 * Authorization + tenant isolation live in the DAL (AGENT.md §3); this handler
 * only validates input, enforces same-origin on the mutation (CSRF, §5), and
 * maps thrown DAL errors onto the standard `{ data, error, meta }` envelope with
 * no internal leakage.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const locations = await listLocations();
    return NextResponse.json(ok(locations));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."),
      { status: 403 },
    );
  }

  const parsed = createLocationSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid location.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const location = await createLocation(parsed.data);
    return NextResponse.json(ok(location), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
