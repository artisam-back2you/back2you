import { NextResponse } from "next/server";

import { ErrorCode, fail, toErrorResponse } from "@/lib/response";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { getTenantTracker } from "@/server/dal/trackers";
import { trackerQrPng } from "@/server/services/tracker-qr";

/**
 * `GET /api/trackers/:code/qr` (SPEC §7, §10.5) — a printable PNG QR encoding the
 * tracker's public landing URL. Staff-gated + tenant-scoped via `getTenantTracker`
 * (so the endpoint isn't an open QR-generation surface). `params` async (§1).
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

export async function GET(req: Request, ctx: RouteContext) {
  const { code: raw } = await ctx.params;
  const code = normalizeTrackerCode(raw);
  if (!code) {
    return NextResponse.json(fail(ErrorCode.NOT_FOUND, "Unknown tracker."), { status: 404 });
  }
  try {
    await getTenantTracker(code); // gates Staff+ and confirms the tenant owns it
    const host = req.headers.get("host") ?? "";
    const png = await trackerQrPng(host, code);
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "private, max-age=3600",
        "content-disposition": `inline; filename="${code}.png"`,
      },
    });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
