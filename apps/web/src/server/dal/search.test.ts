import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";

import { searchByImage, searchByText, type SearchDeps } from "./search";

/**
 * Search DAL (issue #9): threshold gating, per-item KNN, masked projection (no
 * name/exact-location/photo leak), hybrid text fusion, and graceful degradation
 * when Voyage is unconfigured. Raw SQL is stubbed; the SQL text distinguishes the
 * KNN query (`embedding`) from the FTS query (`ts_rank`).
 */

interface Item {
  id: string;
  category: string;
  foundAt: Date;
  location: { name: string | null; building: string | null } | null;
}

function makeDb(opts: {
  knn?: Array<{ id: string; distance: number }>;
  fts?: Array<{ id: string; rank: number }>;
  items?: Item[];
  settings?: unknown;
}) {
  const searchLogCreate = vi.fn(async () => ({}));
  const db = {
    tenant: { findUnique: vi.fn(async () => ({ settings: opts.settings ?? null })) },
    item: { findMany: vi.fn(async () => opts.items ?? []) },
    searchLog: { create: searchLogCreate },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = Array.from(strings).join(" ");
      if (sql.includes("embedding")) return opts.knn ?? [];
      if (sql.includes("ts_rank")) return opts.fts ?? [];
      return [];
    }),
  };
  return { db, searchLogCreate };
}

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  category: "bag",
  foundAt: new Date("2026-07-15T00:00:00.000Z"),
  location: { name: "Front Desk", building: "Main" },
  ...over,
});

const configuredImage = (vec = [1, 2, 3]): Partial<SearchDeps> => ({
  embedImage: vi.fn(async () => vec) as unknown as SearchDeps["embedImage"],
  voyageConfigured: () => true,
});
const configuredText = (vec = [1, 2, 3]): Partial<SearchDeps> => ({
  embedText: vi.fn(async () => vec) as unknown as SearchDeps["embedText"],
  voyageConfigured: () => true,
});

const asDeps = (db: unknown, extra: Partial<SearchDeps>): SearchDeps => ({
  prisma: db as PrismaClient,
  ...extra,
});

describe("searchByImage", () => {
  it("returns a MASKED match above threshold — no name/exact-location/photo leak", async () => {
    const { db } = makeDb({
      knn: [{ id: "i1", distance: 0.1 }], // similarity 0.9 → likely
      items: [item("i1")],
    });
    const r = await searchByImage(
      { tenantId: "A", bytes: new Uint8Array([1]), contentType: "image/jpeg" },
      asDeps(db, configuredImage()),
    );
    expect(r.matches).toHaveLength(1);
    const m = r.matches[0]!;
    expect(m).toEqual({
      ref: expect.stringMatching(/^M-/),
      confidence: "likely",
      similarity: 0.9,
      category: "bag",
      area: "Front Desk",
      foundAt: "2026-07-15",
    });
    // Privacy invariant: never expose the raw id, name, room, or a photo url.
    expect(Object.keys(m)).not.toContain("name");
    expect(Object.keys(m)).not.toContain("id");
    expect(m.ref).not.toBe("i1");
  });

  it("drops matches below the threshold (→ no confident match)", async () => {
    const { db } = makeDb({
      knn: [{ id: "i1", distance: 0.9 }], // similarity 0.1 < 0.45
      items: [item("i1")],
    });
    const r = await searchByImage(
      { tenantId: "A", bytes: new Uint8Array([1]), contentType: "image/jpeg" },
      asDeps(db, configuredImage()),
    );
    expect(r.matches).toEqual([]);
  });

  it("degrades (no embed, no matches) when Voyage is unconfigured", async () => {
    const embedImage = vi.fn();
    const { db } = makeDb({ knn: [{ id: "i1", distance: 0.1 }], items: [item("i1")] });
    const r = await searchByImage(
      { tenantId: "A", bytes: new Uint8Array([1]), contentType: "image/jpeg" },
      asDeps(db, {
        embedImage: embedImage as unknown as SearchDeps["embedImage"],
        voyageConfigured: () => false,
      }),
    );
    expect(r.degraded).toBe(true);
    expect(r.matches).toEqual([]);
    expect(embedImage).not.toHaveBeenCalled();
  });
});

describe("searchByText — hybrid", () => {
  it("fuses semantic + lexical and returns the stronger signal first", async () => {
    const { db } = makeDb({
      knn: [{ id: "i1", distance: 0.5 }], // similarity 0.5 → possible
      fts: [{ id: "i2", rank: 0.3 }], // normalized → 1.0 → likely
      items: [item("i1"), item("i2", { category: "electronics" })],
    });
    const r = await searchByText(
      { tenantId: "A", text: "blue backpack" },
      asDeps(db, configuredText()),
    );
    expect(r.matches.map((m) => m.confidence)).toEqual(["likely", "possible"]);
    expect(r.matches[0]!.category).toBe("electronics"); // i2 (lexical) ranks first
  });

  it("survives a Voyage outage: lexical-only text search still returns matches", async () => {
    const { db } = makeDb({
      fts: [{ id: "i2", rank: 0.5 }], // normalized → 1.0 → likely
      items: [item("i2")],
    });
    const r = await searchByText(
      { tenantId: "A", text: "backpack" },
      asDeps(db, { voyageConfigured: () => false }),
    );
    expect(r.degraded).toBe(true);
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0]!.ref).toMatch(/^M-/);
  });

  it("logs the search (masked refs only)", async () => {
    const { db, searchLogCreate } = makeDb({
      knn: [{ id: "i1", distance: 0.1 }],
      items: [item("i1")],
    });
    await searchByText({ tenantId: "A", text: "x" }, asDeps(db, configuredText()));
    expect(searchLogCreate).toHaveBeenCalledOnce();
    const logged = (
      searchLogCreate.mock.calls[0] as unknown as [
        { data: { topResults: Array<Record<string, unknown>>; queryText: string } },
      ]
    )[0];
    expect(logged.data.topResults[0]).toHaveProperty("ref");
    expect(logged.data.topResults[0]).not.toHaveProperty("name");
  });
});
