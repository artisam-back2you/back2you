import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { isTrackerCode } from "@/lib/tracker-status";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import {
  getPublicTracker,
  issueTrackerBatch,
  linkTrackerToItem,
  listMyTrackers,
  markTrackerFound,
  recoverTrackersForItem,
  registerTracker,
  reportTrackerLost,
} from "./trackers";

/**
 * Trackers DAL (issue #12): issuance RBAC + unique codes, public masking (no
 * owner leak), own-tenant registration + CAS, owner-only loss transitions, staff
 * link-on-find, and system recovery — against a fake Prisma + injected context.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const userA: AuthUser = { userId: "user-a", role: Role.DEFAULT, tenantId: "A" };
const userA2: AuthUser = { userId: "user-a2", role: Role.DEFAULT, tenantId: "A" };

function fake(trackers: Row[] = [], extra: { items?: Row[] } = {}) {
  const f = makeFakePrisma({ items: extra.items ?? [] });
  f.tracker.rows.push(...trackers);
  return f;
}

function trackerRow(over: Partial<Row> = {}): Row {
  return {
    id: over.id ?? "t1",
    tenantId: "A",
    code: "B2Y-ABCD-12",
    status: "UNREGISTERED",
    ownerId: null,
    itemLabel: null,
    linkedItemId: null,
    registeredAt: null,
    reportedLostAt: null,
    createdAt: new Date(),
    ...over,
  };
}

describe("issueTrackerBatch", () => {
  it("Admin mints N unique, well-formed codes + a batch, audited", async () => {
    const f = fake();
    const out = await issueTrackerBatch({ quantity: 5, note: "front desk" }, { user: adminA, prisma: asPrisma(f) });
    expect(out.quantity).toBe(5);
    expect(out.codes).toHaveLength(5);
    expect(new Set(out.codes).size).toBe(5); // unique
    expect(out.codes.every(isTrackerCode)).toBe(true);
    expect(f.tracker.rows).toHaveLength(5);
    expect(f.trackerBatch.rows).toHaveLength(1);
    expect(f.auditLog.rows.some((r) => r.action === "tracker.batch.issue")).toBe(true);
  });
  it("denies Staff (tracker:issue is Admin+)", async () => {
    const f = fake();
    await expect(
      issueTrackerBatch({ quantity: 1 }, { user: staffA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("getPublicTracker", () => {
  it("returns a masked view — status + registered + tenant, never the owner", async () => {
    const f = fake([
      trackerRow({ status: "ACTIVE", ownerId: "user-a", tenant: { displayName: "Acme", disabledAt: null } } as Partial<Row>),
    ]);
    const pub = await getPublicTracker("B2Y-ABCD-12", { prisma: asPrisma(f) });
    expect(pub).toEqual({ code: "B2Y-ABCD-12", status: "ACTIVE", registered: true, tenantName: "Acme" });
    expect(pub).not.toHaveProperty("ownerId");
  });
  it("returns null for unknown code or disabled tenant", async () => {
    const f = fake([trackerRow({ tenant: { displayName: "X", disabledAt: new Date() } } as Partial<Row>)]);
    expect(await getPublicTracker("B2Y-ZZZZ-99", { prisma: asPrisma(f) })).toBeNull();
    expect(await getPublicTracker("B2Y-ABCD-12", { prisma: asPrisma(f) })).toBeNull();
  });
});

describe("registerTracker", () => {
  it("claims an UNREGISTERED tracker for the caller (→ ACTIVE)", async () => {
    const f = fake([trackerRow()]);
    const t = await registerTracker("B2Y-ABCD-12", { itemLabel: "Blue bag" }, { user: userA, prisma: asPrisma(f) });
    expect(t.status).toBe("ACTIVE");
    expect(t.ownerId).toBe("user-a");
    expect(f.auditLog.rows.some((r) => r.action === "tracker.register")).toBe(true);
  });
  it("a foreign-tenant code is NotFound (no cross-tenant oracle)", async () => {
    const f = fake([trackerRow({ tenantId: "B" })]);
    await expect(
      registerTracker("B2Y-ABCD-12", {}, { user: userA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
  it("an already-registered tracker is a Conflict", async () => {
    const f = fake([trackerRow({ status: "ACTIVE", ownerId: "someone" })]);
    await expect(
      registerTracker("B2Y-ABCD-12", {}, { user: userA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("owner loss transitions", () => {
  it("owner reports lost then marks found; non-owner is Forbidden", async () => {
    const f = fake([trackerRow({ status: "ACTIVE", ownerId: "user-a" })]);
    const lost = await reportTrackerLost("B2Y-ABCD-12", { user: userA, prisma: asPrisma(f) });
    expect(lost.status).toBe("REPORTED_LOST");
    const found = await markTrackerFound("B2Y-ABCD-12", { user: userA, prisma: asPrisma(f) });
    expect(found.status).toBe("ACTIVE");
    await expect(
      reportTrackerLost("B2Y-ABCD-12", { user: userA2, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("an illegal transition is a Conflict (report-lost on UNREGISTERED)", async () => {
    const f = fake([trackerRow({ status: "REPORTED_LOST", ownerId: "user-a" })]);
    await expect(
      reportTrackerLost("B2Y-ABCD-12", { user: userA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("linkTrackerToItem", () => {
  it("Staff link a found tracker to a tenant item (records linkedItemId)", async () => {
    const f = fake(
      [trackerRow({ status: "REPORTED_LOST", ownerId: "user-a" })],
      { items: [{ id: "item1", tenantId: "A", category: "wallet", status: "AVAILABLE" }] },
    );
    const t = await linkTrackerToItem("B2Y-ABCD-12", { itemId: "item1" }, { user: staffA, prisma: asPrisma(f) });
    expect(t.linkedItemId).toBe("item1");
    expect(f.auditLog.rows.some((r) => r.action === "tracker.link")).toBe(true);
  });
  it("a cross-tenant / missing item is NotFound", async () => {
    const f = fake(
      [trackerRow({ ownerId: "user-a" })],
      { items: [{ id: "itemB", tenantId: "B", category: "bag", status: "AVAILABLE" }] },
    );
    await expect(
      linkTrackerToItem("B2Y-ABCD-12", { itemId: "itemB" }, { user: staffA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
  it("denies a Default user (tracker:link is Staff+)", async () => {
    const f = fake([trackerRow({ ownerId: "user-a" })], { items: [{ id: "item1", tenantId: "A", category: "x", status: "AVAILABLE" }] });
    await expect(
      linkTrackerToItem("B2Y-ABCD-12", { itemId: "item1" }, { user: userA, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("recoverTrackersForItem (system hook)", () => {
  it("recovers ACTIVE/REPORTED_LOST trackers linked to the item, leaves others", async () => {
    const f = fake([
      trackerRow({ id: "t1", code: "B2Y-AAAA-11", status: "REPORTED_LOST", linkedItemId: "item1", ownerId: "u" }),
      trackerRow({ id: "t2", code: "B2Y-BBBB-22", status: "ACTIVE", linkedItemId: "item1", ownerId: "u" }),
      trackerRow({ id: "t3", code: "B2Y-CCCC-33", status: "ACTIVE", linkedItemId: "other", ownerId: "u" }),
    ]);
    const n = await recoverTrackersForItem({ itemId: "item1", tenantId: "A" }, { prisma: asPrisma(f) });
    expect(n).toBe(2);
    expect(f.tracker.rows.find((r) => r.id === "t1")!.status).toBe("RECOVERED");
    expect(f.tracker.rows.find((r) => r.id === "t2")!.status).toBe("RECOVERED");
    expect(f.tracker.rows.find((r) => r.id === "t3")!.status).toBe("ACTIVE"); // different item untouched
  });
  it("never throws (best-effort) and returns 0 on error", async () => {
    const broken = { tracker: { updateMany: async () => { throw new Error("db down"); } } };
    await expect(
      recoverTrackersForItem({ itemId: "x", tenantId: "A" }, { prisma: asPrisma(broken) }),
    ).resolves.toBe(0);
  });
});

describe("listMyTrackers", () => {
  it("returns only the caller's own trackers", async () => {
    const f = fake([
      trackerRow({ id: "t1", code: "B2Y-AAAA-11", ownerId: "user-a", status: "ACTIVE" }),
      trackerRow({ id: "t2", code: "B2Y-BBBB-22", ownerId: "user-a2", status: "ACTIVE" }),
    ]);
    const mine = await listMyTrackers({ user: userA, prisma: asPrisma(f) });
    expect(mine.map((t) => t.id)).toEqual(["t1"]);
  });
});
