import { NextResponse, type NextRequest } from "next/server";

import { csvField } from "@/lib/csv";
import { ErrorCode, fail, toErrorResponse } from "@/lib/response";
import {
  claimsExportRows,
  inventoryExportRows,
} from "@/server/dal/reports";

/**
 * `GET /api/reports/export?type=inventory|claims` (SPEC §10.6, §12) — Staff.
 * Streamed, tenant/role-scoped CSV. Auth + scoping run in the DAL FIRST (so an
 * auth failure is a proper error envelope, not a corrupt 200 stream); the rows
 * are then chunked out as CSV. `csvField` neutralizes formula injection (#8).
 */
export const dynamic = "force-dynamic";

const COLUMNS: Record<string, readonly string[]> = {
  inventory: ["id", "name", "category", "status", "location", "foundAt", "createdAt"],
  claims: ["referenceCode", "status", "itemName", "itemCategory", "claimant", "createdAt", "collectedAt"],
};

export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  if (type !== "inventory" && type !== "claims") {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "type must be 'inventory' or 'claims'."),
      { status: 400 },
    );
  }

  // Authorize + fetch BEFORE committing to a 200 stream.
  let rows: Array<Record<string, unknown>>;
  try {
    const fetched =
      type === "inventory" ? await inventoryExportRows() : await claimsExportRows();
    rows = fetched as unknown as Array<Record<string, unknown>>;
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }

  const columns = COLUMNS[type]!;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(columns.join(",") + "\n"));
      for (const row of rows) {
        const line = columns.map((c) => csvField(row[c])).join(",") + "\n";
        controller.enqueue(encoder.encode(line));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
