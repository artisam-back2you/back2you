import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma, type FakePrisma, type Row } from "@/test-support/fake-prisma";

import { createLostReport, matchLostReportsForItem } from "./lost-reports";

/**
 * Lost-report DAL (issue #46): public create (guest upsert + best-effort embed,
 * tenant-pinned) and the system match hook (KNN → gate → PII-free notify → mark
 * MATCHED, best-effort never-throws). Raw SQL is seamed via injected
 * `$queryRaw`/`$executeRaw` spies (the search.ts test pattern); no DB.
 */

interface RawSeam {
  knn?: Array<{ id: string; reporterId: string; referenceCode: string; distance: number }>;
}

function makeDb(seam: RawSeam = {}): FakePrisma & {
  $queryRaw: ReturnType<typeof vi.fn>;
  $executeRaw: ReturnType<typeof vi.fn>;
} {
  const fake = makeFakePrisma({});
  return Object.assign(fake, {
    $queryRaw: vi.fn(async () => seam.knn ?? []),
    $executeRaw: vi.fn(async () => 1),
  });
}

const asPrisma = (f: unknown) => f as unknown as PrismaClient;
const vector = Array.from({ length: 1024 }, () => 0.01);

describe("createLostReport", () => {
  it("persists a tenant-scoped report, upserts a guest reporter, and embeds (best-effort)", async () => {
    const db = makeDb();
    const embedText = vi.fn(async () => vector);
    const res = await createLostReport(
      "A",
      { category: "Bottle", description: "Blue metal water bottle", contact: "me@example.com" },
      { prisma: asPrisma(db), embedText, voyageConfigured: () => true },
    );

    expect(res.referenceCode).toMatch(/^LR-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(res.status).toBe("OPEN");
    expect(res.notifyEnabled).toBe(true);

    const stored = db.lostReport.rows.find((r) => r.id === res.id)!;
    expect(stored.tenantId).toBe("A");
    expect(stored.reporterId).toBeTruthy();
    expect(db.user.rows.some((u) => u.username === "guest:me@example.com" && u.tenantId === "A")).toBe(true);
    expect(embedText).toHaveBeenCalledWith("Blue metal water bottle", "document", undefined);
    expect(db.$executeRaw).toHaveBeenCalled(); // vector stored via raw SQL
  });

  it("persists without a contact but cannot proactively notify", async () => {
    const db = makeDb();
    const res = await createLostReport(
      "A",
      { category: "Jacket", description: "Green rain jacket" },
      { prisma: asPrisma(db), voyageConfigured: () => false },
    );
    expect(res.notifyEnabled).toBe(false);
    const stored = db.lostReport.rows.find((r) => r.id === res.id)!;
    expect(stored.reporterId ?? null).toBeNull();
    expect(db.user.rows.length).toBe(0); // no guest created
  });

  it("rejects an invalid payload", async () => {
    const db = makeDb();
    await expect(
      createLostReport("A", { category: "", description: "x" }, { prisma: asPrisma(db) }),
    ).rejects.toThrow();
  });
});

describe("matchLostReportsForItem", () => {
  function seedItemAndReport(db: FakePrisma) {
    const item: Row = { id: "item1", tenantId: "A", category: "Bottle" };
    db.item.rows.push(item);
    const reporter: Row = { id: "rep1", tenantId: "A", username: "guest:me", role: "DEFAULT", name: "Guest", notificationOptOut: false };
    db.user.rows.push(reporter);
    const report: Row = { id: "lr1", tenantId: "A", reporterId: "rep1", referenceCode: "LR-AAAA-1111", status: "OPEN", notifyOptIn: true };
    db.lostReport.rows.push(report);
  }

  it("notifies the reporter (PII-free) and marks the report MATCHED on a likely match", async () => {
    const db = makeDb({ knn: [{ id: "lr1", reporterId: "rep1", referenceCode: "LR-AAAA-1111", distance: 0.1 }] });
    seedItemAndReport(db);

    const count = await matchLostReportsForItem({ itemId: "item1", tenantId: "A" }, { prisma: asPrisma(db) });
    expect(count).toBe(1);

    const report = db.lostReport.rows.find((r) => r.id === "lr1")!;
    expect(report.status).toBe("MATCHED");
    expect(report.matchedItemId).toBe("item1");

    // A PII-free notification was recorded: only reference + category, no finder.
    const notif = db.notification.rows[0]!;
    const payload = notif.payload as Record<string, unknown>;
    expect(payload).toEqual({ referenceCode: "LR-AAAA-1111", itemCategory: "Bottle" });
    expect(JSON.stringify(notif)).not.toMatch(/finder|storageKey|photo|latitude/i);
  });

  it("does NOT match below the similarity floor", async () => {
    const db = makeDb({ knn: [{ id: "lr1", reporterId: "rep1", referenceCode: "LR-AAAA-1111", distance: 0.9 }] });
    seedItemAndReport(db);
    const count = await matchLostReportsForItem({ itemId: "item1", tenantId: "A" }, { prisma: asPrisma(db) });
    expect(count).toBe(0);
    expect(db.lostReport.rows.find((r) => r.id === "lr1")!.status).toBe("OPEN");
    expect(db.notification.rows.length).toBe(0);
  });

  it("is best-effort: a raw-query failure returns 0 and never throws", async () => {
    const db = makeDb();
    db.item.rows.push({ id: "item1", tenantId: "A", category: "Bottle" });
    db.$queryRaw = vi.fn(async () => {
      throw new Error("db down");
    });
    await expect(
      matchLostReportsForItem({ itemId: "item1", tenantId: "A" }, { prisma: asPrisma(db) }),
    ).resolves.toBe(0);
  });

  it("returns 0 when the item isn't in the tenant (no cross-tenant match)", async () => {
    const db = makeDb({ knn: [{ id: "lr1", reporterId: "rep1", referenceCode: "LR-AAAA-1111", distance: 0.1 }] });
    seedItemAndReport(db);
    const count = await matchLostReportsForItem({ itemId: "item1", tenantId: "B" }, { prisma: asPrisma(db) });
    expect(count).toBe(0);
  });
});
