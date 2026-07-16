import { afterEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { __clearTestCurrentUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { NotFoundError, ValidationError } from "./errors";
import {
  attachItemPhoto,
  removeItemPhoto,
  setPrimaryItemPhoto,
} from "./item-photos";

/**
 * Item-photos acceptance tests (issue #8): the presign→attach second half
 * re-verifies the object (magic bytes) + confirms the storage key belongs to the
 * caller's tenant, maintains the single-primary invariant, and triggers the
 * embedding seam — all tenant-scoped.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };

function seed(itemExtra: Partial<Row> = {}, photos: Row[] = []) {
  const item: Row = {
    id: "itemA",
    tenantId: "A",
    name: "A-backpack",
    category: "bag",
    status: "AVAILABLE",
    foundAt: new Date(),
    loggedById: "staff-a",
    metadata: {},
    primaryPhotoId: null,
    ...itemExtra,
  };
  return makeFakePrisma({ items: [item], itemPhotos: photos });
}

const okVerify = vi.fn(async () => ({ ok: true, detectedType: "image/jpeg" as const }));
const enqueue = vi.fn(async () => ({ enqueued: false }));

afterEach(() => {
  __clearTestCurrentUser();
  vi.clearAllMocks();
});

describe("attachItemPhoto", () => {
  const goodInput = {
    storageKey: "tenants/A/items/photo.jpg",
    contentType: "image/jpeg",
  };

  it("attaches the first photo as primary, points the item at it, and triggers embedding", async () => {
    const fake = seed();
    const view = await attachItemPhoto("itemA", goodInput, {
      user: staffA,
      prisma: asPrisma(fake),
      verifyImage: okVerify,
      enqueue,
    });

    expect(view.isPrimary).toBe(true);
    expect(fake.itemPhoto.rows).toHaveLength(1);
    expect(fake.item.rows[0]!.primaryPhotoId).toBe(view.id);
    expect(enqueue).toHaveBeenCalledWith(view.id); // embedding seam fired
    expect(fake.auditLog.create).toHaveBeenCalled();
  });

  it("REJECTS a storage key from another tenant (ValidationError)", async () => {
    const fake = seed();
    await expect(
      attachItemPhoto(
        "itemA",
        { storageKey: "tenants/B/items/x.jpg", contentType: "image/jpeg" },
        { user: staffA, prisma: asPrisma(fake), verifyImage: okVerify, enqueue },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fake.itemPhoto.rows).toHaveLength(0);
  });

  it("REJECTS an object whose magic bytes are not a real image (ValidationError)", async () => {
    const fake = seed();
    const badVerify = vi.fn(async () => ({ ok: false, detectedType: null }));
    await expect(
      attachItemPhoto("itemA", goodInput, {
        user: staffA,
        prisma: asPrisma(fake),
        verifyImage: badVerify,
        enqueue,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fake.itemPhoto.rows).toHaveLength(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("still succeeds when the embedding enqueue throws (best-effort seam)", async () => {
    const fake = seed();
    const throwingEnqueue = vi.fn(async () => {
      throw new Error("queue down");
    });
    const view = await attachItemPhoto("itemA", goodInput, {
      user: staffA,
      prisma: asPrisma(fake),
      verifyImage: okVerify,
      enqueue: throwingEnqueue,
    });
    expect(view.id).toBeTruthy();
    expect(fake.itemPhoto.rows).toHaveLength(1); // attach committed regardless
  });

  it("returns NotFoundError attaching to a cross-tenant item", async () => {
    const fake = seed({ id: "itemB", tenantId: "B" });
    await expect(
      attachItemPhoto(
        "itemB",
        { storageKey: "tenants/A/items/x.jpg", contentType: "image/jpeg" },
        { user: staffA, prisma: asPrisma(fake), verifyImage: okVerify, enqueue },
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("removeItemPhoto", () => {
  it("removes a photo and clears the item's primary pointer when it was primary", async () => {
    const fake = seed({ primaryPhotoId: "pA" }, [
      {
        id: "pA",
        tenantId: "A",
        itemId: "itemA",
        storageKey: "tenants/A/items/pA.jpg",
        contentType: "image/jpeg",
        isPrimary: true,
        createdAt: new Date(),
      },
    ]);
    const res = await removeItemPhoto("itemA", "pA", {
      user: staffA,
      prisma: asPrisma(fake),
    });
    expect(res.id).toBe("pA");
    expect(fake.itemPhoto.rows).toHaveLength(0);
    expect(fake.item.rows[0]!.primaryPhotoId).toBeNull();
  });

  it("returns NotFoundError for a photo that does not belong to the item", async () => {
    const fake = seed();
    await expect(
      removeItemPhoto("itemA", "ghost", { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("setPrimaryItemPhoto", () => {
  it("promotes the chosen photo and repoints the item at it", async () => {
    const fake = seed({ primaryPhotoId: "p1" }, [
      {
        id: "p1",
        tenantId: "A",
        itemId: "itemA",
        storageKey: "tenants/A/items/p1.jpg",
        contentType: "image/jpeg",
        isPrimary: true,
        createdAt: new Date(),
      },
      {
        id: "p2",
        tenantId: "A",
        itemId: "itemA",
        storageKey: "tenants/A/items/p2.jpg",
        contentType: "image/jpeg",
        isPrimary: false,
        createdAt: new Date(),
      },
    ]);
    const res = await setPrimaryItemPhoto("itemA", "p2", {
      user: staffA,
      prisma: asPrisma(fake),
    });
    expect(res.id).toBe("p2");
    expect(fake.item.rows[0]!.primaryPhotoId).toBe("p2");
    expect(fake.itemPhoto.rows.find((r) => r.id === "p2")!.isPrimary).toBe(true);
  });
});
