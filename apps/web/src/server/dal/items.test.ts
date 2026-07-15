import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import {
  __clearTestCurrentUser,
  __setTestCurrentUser,
} from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { adminListItemsForTenant } from "./admin";
import { ForbiddenError, NotFoundError, TenantScopeError } from "./errors";
import { createItem, getItem, listItems, updateItem } from "./items";

/**
 * Cross-tenant isolation + fail-closed authorization through the DAL.
 *
 * These are the acceptance tests for issue #4: tenant A must never read or write
 * tenant B's rows via the scoped DAL; a session-less mutation is rejected; and
 * SuperAdmin cross-tenant reach works ONLY through the explicit admin function.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const defaultA: AuthUser = {
  userId: "user-a",
  role: Role.DEFAULT,
  tenantId: "A",
};
const superAdmin: AuthUser = {
  userId: "root",
  role: Role.SUPER_ADMIN,
  tenantId: null,
};

function seed() {
  const itemsSeed: Row[] = [
    {
      id: "itemA",
      tenantId: "A",
      name: "A-backpack",
      category: "bag",
      status: "AVAILABLE",
      foundAt: new Date(),
      loggedById: "admin-a",
      metadata: {},
    },
    {
      id: "itemB",
      tenantId: "B",
      name: "B-umbrella",
      category: "misc",
      status: "AVAILABLE",
      foundAt: new Date(),
      loggedById: "admin-b",
      metadata: {},
    },
  ];
  return makeFakePrisma({ items: itemsSeed });
}

afterEach(() => __clearTestCurrentUser());

describe("DAL tenant isolation — reads", () => {
  it("lists only the caller's tenant rows", async () => {
    const fake = seed();
    const rows = await listItems(
      {},
      { user: adminA, prisma: asPrisma(fake) },
    );
    expect(rows.map((r) => r.id)).toEqual(["itemA"]);
    expect(rows.some((r) => r.id === "itemB")).toBe(false);
  });

  it("DENIES a cross-tenant read (tenant B row is 'not found' for tenant A)", async () => {
    const fake = seed();
    await expect(
      getItem("itemB", { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("DAL tenant isolation — writes", () => {
  it("DENIES a cross-tenant update and leaves the target row untouched", async () => {
    const fake = seed();
    await expect(
      updateItem(
        "itemB",
        { name: "hacked" },
        { user: adminA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    const itemB = fake.item.rows.find((r) => r.id === "itemB");
    expect(itemB?.name).toBe("B-umbrella"); // unchanged
  });

  it("stamps new rows with the caller's tenant (never client input)", async () => {
    const fake = seed();
    const created = await createItem(
      { name: "new", category: "bag", foundAt: new Date() },
      { user: adminA, prisma: asPrisma(fake) },
    );
    expect(created.tenantId).toBe("A");
    // audit trail was written for the mutation
    expect(fake.auditLog.create).toHaveBeenCalledOnce();
  });
});

describe("DAL fail-closed authorization", () => {
  it("rejects a mutation when no session resolves (UnauthorizedError)", async () => {
    __setTestCurrentUser(null); // getCurrentUser() -> null
    const fake = seed();
    await expect(
      createItem(
        { name: "x", category: "bag", foundAt: new Date() },
        { prisma: asPrisma(fake) }, // no injected user -> resolves via session
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects an action the role may not perform (ForbiddenError)", async () => {
    const fake = seed();
    await expect(
      createItem(
        { name: "x", category: "bag", foundAt: new Date() },
        { user: defaultA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("SuperAdmin cross-tenant access", () => {
  it("CANNOT use the scoped path (TenantScopeError)", async () => {
    const fake = seed();
    await expect(
      listItems({}, { user: superAdmin, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it("reads across tenants ONLY via the explicit admin function", async () => {
    const fake = seed();
    const rows = await adminListItemsForTenant("B", {
      user: superAdmin,
      prisma: asPrisma(fake),
    });
    expect(rows.map((r) => r.id)).toEqual(["itemB"]);
  });

  it("denies the admin function to non-SuperAdmin callers", async () => {
    const fake = seed();
    await expect(
      adminListItemsForTenant("B", { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
