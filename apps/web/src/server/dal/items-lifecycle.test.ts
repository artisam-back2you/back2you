import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { __clearTestCurrentUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import { archiveItem, createItem, getInventoryStats, updateItem } from "./items";

/**
 * Item lifecycle acceptance tests (issue #8): the SPEC §5.1 status state machine
 * is enforced in the DAL, Admin-only archive/delete is gated, and dashboard
 * stats are tenant-scoped.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };

function seedItem(status: string, extra: Partial<Row> = {}): Row {
  return {
    id: "itemA",
    tenantId: "A",
    name: "A-backpack",
    category: "bag",
    status,
    foundAt: new Date(),
    loggedById: "admin-a",
    metadata: {},
    ...extra,
  };
}

afterEach(() => __clearTestCurrentUser());

describe("status state machine (updateItem)", () => {
  it("allows a legal transition AVAILABLE → PENDING_CLAIM", async () => {
    const fake = makeFakePrisma({ items: [seedItem("AVAILABLE")] });
    const updated = await updateItem(
      "itemA",
      { status: "PENDING_CLAIM" },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(updated.status).toBe("PENDING_CLAIM");
  });

  it("rejects an illegal transition RETURNED → AVAILABLE (ConflictError, row untouched)", async () => {
    const fake = makeFakePrisma({ items: [seedItem("RETURNED")] });
    await expect(
      updateItem(
        "itemA",
        { status: "AVAILABLE" },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.item.rows[0]!.status).toBe("RETURNED"); // unchanged
  });

  it("treats a same-status PATCH as idempotent (no ConflictError)", async () => {
    const fake = makeFakePrisma({ items: [seedItem("RETURNED")] });
    const updated = await updateItem(
      "itemA",
      { status: "RETURNED", name: "renamed" },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(updated.status).toBe("RETURNED");
    expect(updated.name).toBe("renamed");
  });

  it("folds free-text notes into the metadata bag", async () => {
    const fake = makeFakePrisma({ items: [seedItem("AVAILABLE")] });
    await updateItem(
      "itemA",
      { notes: "left at front desk" },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(
      (fake.item.rows[0]!.metadata as Record<string, unknown>).notes,
    ).toBe("left at front desk");
  });
});

describe("createItem folds notes + stamps tenant/logger", () => {
  it("persists notes under metadata and derives loggedById from the session", async () => {
    const fake = makeFakePrisma({ items: [] });
    const created = await createItem(
      { name: "phone", category: "electronics", foundAt: new Date(), notes: "black case" },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(created.tenantId).toBe("A");
    expect(created.loggedById).toBe("staff-a");
    expect((created.metadata as Record<string, unknown>).notes).toBe("black case");
  });
});

describe("archiveItem — Admin only (item:delete)", () => {
  it("lets an Admin archive an item (AVAILABLE → ARCHIVED, audited)", async () => {
    const fake = makeFakePrisma({ items: [seedItem("AVAILABLE")] });
    const archived = await archiveItem("itemA", {
      user: adminA,
      prisma: asPrisma(fake),
    });
    expect(archived.status).toBe("ARCHIVED");
    expect(fake.auditLog.create).toHaveBeenCalled();
  });

  it("DENIES a Staff user (ForbiddenError — delete is Admin+)", async () => {
    const fake = makeFakePrisma({ items: [seedItem("AVAILABLE")] });
    await expect(
      archiveItem("itemA", { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(fake.item.rows[0]!.status).toBe("AVAILABLE"); // unchanged
  });

  it("returns NotFoundError for a cross-tenant id (no IDOR oracle)", async () => {
    const fake = makeFakePrisma({
      items: [{ ...seedItem("AVAILABLE"), id: "itemB", tenantId: "B" }],
    });
    await expect(
      archiveItem("itemB", { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("getInventoryStats — tenant-scoped dashboard counters", () => {
  it("counts active inventory (excludes archived) and per-status buckets for the caller's tenant only", async () => {
    const fake = makeFakePrisma({
      items: [
        seedItem("AVAILABLE", { id: "a1" }),
        seedItem("AVAILABLE", { id: "a2" }),
        seedItem("PENDING_CLAIM", { id: "p1" }),
        seedItem("ARCHIVED", { id: "z1" }),
        // another tenant's rows must never be counted
        { ...seedItem("AVAILABLE"), id: "b1", tenantId: "B" },
      ],
    });
    const stats = await getInventoryStats({ user: staffA, prisma: asPrisma(fake) });
    expect(stats.available).toBe(2);
    expect(stats.pendingClaims).toBe(1);
    expect(stats.total).toBe(3); // 4 tenant-A rows − 1 archived
    expect(typeof stats.returnedToday).toBe("number");
  });
});
