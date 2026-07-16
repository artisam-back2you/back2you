import { NextResponse } from "next/server";

import { ok, toErrorResponse } from "@/lib/response";
import { listMyTrackers } from "@/server/dal/trackers";

/**
 * `GET /api/trackers/mine` — the authenticated caller's OWN registered trackers
 * (any role). Self-scoped in the DAL (`ownerId = you`).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const trackers = await listMyTrackers();
    return NextResponse.json(ok(trackers));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
