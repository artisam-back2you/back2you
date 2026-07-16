import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";

import {
  backfillPendingEmbeddings,
  embedAndStorePhoto,
  type EmbeddingDeps,
} from "./embeddings";

/**
 * Embedding pipeline (issue #9): best-effort indexing that never throws, skips
 * cleanly when Voyage is unconfigured, and stores the vector via raw SQL.
 */

const photo = {
  id: "p1",
  storageKey: "tenants/A/items/p1.jpg",
  contentType: "image/jpeg",
  tenantId: "A",
};

function makeDb(found: typeof photo | null = photo, pending: { id: string }[] = []) {
  return {
    itemPhoto: {
      findUnique: vi.fn(async () => found),
      findMany: vi.fn(async () => pending),
    },
    $executeRaw: vi.fn(async () => 1),
  };
}

const okDeps = (
  db: ReturnType<typeof makeDb>,
  embed = vi.fn(async () => [0.1, 0.2, 0.3]),
): EmbeddingDeps => ({
  prisma: db as unknown as PrismaClient,
  getBytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
  embed: embed as unknown as EmbeddingDeps["embed"],
  voyageConfigured: () => true,
});

describe("embedAndStorePhoto", () => {
  it("embeds and stores the vector (status=embedded, raw UPDATE issued)", async () => {
    const db = makeDb();
    const r = await embedAndStorePhoto("p1", okDeps(db));
    expect(r.status).toBe("embedded");
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("SKIPS (no work) when Voyage is unconfigured — leaves the row retryable", async () => {
    const db = makeDb();
    const r = await embedAndStorePhoto("p1", {
      ...okDeps(db),
      voyageConfigured: () => false,
    });
    expect(r).toEqual({ status: "skipped", reason: "not_configured" });
    expect(db.itemPhoto.findUnique).not.toHaveBeenCalled();
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });

  it("returns not_found for a missing photo", async () => {
    const db = makeDb(null);
    const r = await embedAndStorePhoto("ghost", okDeps(db));
    expect(r.status).toBe("not_found");
  });

  it("forwards bounded voyageOptions to the embedder (time-boxed inline path)", async () => {
    const db = makeDb();
    const embed = vi.fn(async () => [0.1, 0.2, 0.3]);
    await embedAndStorePhoto("p1", {
      prisma: db as unknown as PrismaClient,
      getBytes: vi.fn(async () => new Uint8Array([1])),
      embed: embed as unknown as EmbeddingDeps["embed"],
      voyageConfigured: () => true,
      voyageOptions: { maxAttempts: 1, timeoutMs: 8000 },
    });
    expect(embed).toHaveBeenCalledWith(expect.anything(), "image/jpeg", "document", {
      maxAttempts: 1,
      timeoutMs: 8000,
    });
  });

  it("NEVER throws on an embed failure — returns status=failed, no write", async () => {
    const db = makeDb();
    const embed = vi.fn(async () => {
      throw new Error("voyage down");
    });
    const r = await embedAndStorePhoto("p1", okDeps(db, embed));
    expect(r.status).toBe("failed");
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("backfillPendingEmbeddings", () => {
  it("processes pending photos and tallies results", async () => {
    const db = makeDb(photo, [{ id: "p1" }, { id: "p2" }]);
    // findUnique is called per-id inside the loop; return the same shape.
    const res = await backfillPendingEmbeddings({ limit: 10 }, okDeps(db));
    expect(res.scanned).toBe(2);
    expect(res.embedded).toBe(2);
    expect(res.failed).toBe(0);
  });
});
