import { listItemsQuerySchema } from "@/lib/schemas/item";
import { fail, toErrorResponse } from "@/lib/response";
import { NextResponse } from "next/server";
import { listItems, type ItemFilter } from "@/server/dal/items";
import type { Item } from "@/generated/prisma/client";

/**
 * `GET /api/items/export` (SPEC §10.6 CSV export) — Staff, tenant-scoped.
 *
 * Streams the filtered inventory as CSV. Rows are pulled in cursor-paginated
 * batches through the tenant-scoped DAL and written to the response as they
 * arrive (AGENT.md §12 "stream CSV exports") — the whole table is never buffered
 * in memory. The same filters as `GET /api/items` apply (pagination params are
 * ignored — an export spans the full result set).
 */
export const dynamic = "force-dynamic";

const BATCH = 200;

const COLUMNS = [
  "id",
  "name",
  "category",
  "status",
  "locationId",
  "foundAt",
  "createdAt",
] as const;

/** RFC-4180-ish CSV field escaping. */
function csvField(value: unknown): string {
  const s =
    value == null
      ? ""
      : value instanceof Date
        ? value.toISOString()
        : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvRow(item: Item): string {
  return COLUMNS.map((c) => csvField((item as Record<string, unknown>)[c])).join(",") + "\n";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw: Record<string, string> = {};
  for (const [k, v] of url.searchParams.entries()) raw[k] = v;

  const parsed = listItemsQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(fail("VALIDATION", "Invalid query."), {
      status: 400,
    });
  }

  const filter: ItemFilter = {
    status: parsed.data.status,
    category: parsed.data.category,
    q: parsed.data.q,
    locationId: parsed.data.locationId,
    foundFrom: parsed.data.foundFrom,
    foundTo: parsed.data.foundTo,
  };

  // Authorize eagerly (fetch the first batch) so an auth/tenant failure becomes a
  // proper error envelope BEFORE we commit to a 200 streaming response.
  let firstBatch: Item[];
  try {
    firstBatch = await listItems({ ...filter, take: BATCH });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(COLUMNS.join(",") + "\n"));

      let batch = firstBatch;
      while (batch.length > 0) {
        for (const item of batch) controller.enqueue(encoder.encode(csvRow(item)));
        if (batch.length < BATCH) break;
        const cursor = batch[batch.length - 1]!.id;
        try {
          batch = await listItems({ ...filter, take: BATCH, cursor });
        } catch {
          break; // stop streaming on a mid-export failure (partial CSV is fine)
        }
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inventory-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
