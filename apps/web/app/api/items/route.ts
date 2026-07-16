import { NextResponse } from "next/server";

import { createItemSchema, listItemsQuerySchema } from "@/lib/schemas/item";
import { isSameOrigin, readJson } from "@/lib/http/request";
import { ErrorCode, fail, ok, toErrorResponse } from "@/lib/response";
import { createItem, listItemsPage } from "@/server/dal/items";

/**
 * `/api/items` (SPEC §10.2) — Staff, tenant-scoped.
 *   GET  → list/filter/paginate inventory (category, status, date, location, q).
 *   POST → log a found item (Zod `.strict()`; audited in the DAL).
 *
 * Authorization + tenant isolation live in the DAL (AGENT.md §3); this handler
 * validates input, enforces same-origin on the mutation (CSRF, §5), and maps DAL
 * errors onto the `{ data, error, meta }` envelope with no internal leakage.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw: Record<string, string> = {};
  for (const [k, v] of url.searchParams.entries()) raw[k] = v;

  const parsed = listItemsQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid query.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const { items, total, page, pageSize } = await listItemsPage(parsed.data);
    return NextResponse.json(
      ok(items, { page, pageSize, total, pageCount: Math.ceil(total / pageSize) }),
    );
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

  const parsed = createItemSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json(
      fail(ErrorCode.VALIDATION, "Invalid item.", {
        details: parsed.error.issues,
      }),
      { status: 400 },
    );
  }

  try {
    const item = await createItem(parsed.data);
    return NextResponse.json(ok(item), { status: 201 });
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
