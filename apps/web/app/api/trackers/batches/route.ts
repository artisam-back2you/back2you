import { NextResponse } from "next/server";

import { issueBatchSchema } from "@/lib/schemas/tracker";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { issueTrackerBatch } from "@/server/dal/trackers";

/**
 * `POST /api/trackers/batches` (SPEC §10.5) — Admin issues a batch of N tracker
 * codes for their tenant. Auth + RBAC (`tracker:issue`) live in the DAL; this
 * handler enforces same-origin (CSRF) + first-pass Zod, returns the minted codes.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(fail(ErrorCode.FORBIDDEN, "Cross-origin request rejected."), {
      status: 403,
    });
  }
  const parsed = issueBatchSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid batch request.", { details: parsed.error.issues }),
      { status: 400 },
    );
  }
  try {
    const batch = await issueTrackerBatch(parsed.data);
    return NextResponse.json(ok(batch), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
