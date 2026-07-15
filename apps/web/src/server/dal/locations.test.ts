import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import {
  __clearTestCurrentUser,
  __setTestCurrentUser,
} from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import {
  createLocation,
  deleteLocation,
  getLocation,
  listLocations,
  updateLocation,
} from "./locations";

/**
 * Acceptance tests for issue #7 (Locations DAL):
 *   - tenant isolation: tenant A can never read/update/delete tenant B's rows;
 *   - RBAC: a non-Staff (DEFAULT) role is denied `location:manage`;
 *   - Zod: out-of-range latitude/longitude are rejected before persistence.
 *
 * Prisma is a fake in-memory double + injected user context — no database.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const defaultA: AuthUser = {
  userId: "user-a",
  role: Role.DEFAULT,
  tenantId: "A",
};

function seed() {
  const locations: Row[] = [
    {
      id: "locA",
      tenantId: "A",
      name: "A-lobby",
      description: null,
      building: "Main",
      room: "101",
      latitude: 14.5995,
      longitude: 120.9842,
      createdAt: new Date(),
    },
    {
      id: "locB",
      tenantId: "B",
      name: "B-warehouse",
      description: null,
      building: null,
      room: null,
      latitude: 1.3521,
      longitude: 103.8198,
      createdAt: new Date(),
    },
  ];
  return makeFakePrisma({ locations });
}

afterEach(() => __clearTestCurrentUser());

describe("Locations DAL — tenant isolation", () => {
  it("lists only the caller's tenant rows", async () => {
    const fake = seed();
    const rows = await listLocations({ user: staffA, prisma: asPrisma(fake) });
    expect(rows.map((r) => r.id)).toEqual(["locA"]);
    expect(rows.some((r) => r.id === "locB")).toBe(false);
  });

  it("DENIES a cross-tenant read (tenant B row is 'not found' for tenant A)", async () => {
    const fake = seed();
    await expect(
      getLocation("locB", { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("DENIES a cross-tenant update and leaves the target row untouched", async () => {
    const fake = seed();
    await expect(
      updateLocation(
        "locB",
        { name: "hacked" },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    const locB = fake.location.rows.find((r) => r.id === "locB");
    expect(locB?.name).toBe("B-warehouse"); // unchanged
  });

  it("DENIES a cross-tenant delete and leaves the target row present", async () => {
    const fake = seed();
    await expect(
      deleteLocation("locB", { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.location.rows.some((r) => r.id === "locB")).toBe(true);
  });

  it("stamps new rows with the caller's tenant (never client input)", async () => {
    const fake = seed();
    const created = await createLocation(
      { name: "storage room", latitude: 40.7128, longitude: -74.006 },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(created.tenantId).toBe("A");
    expect(created.latitude).toBe(40.7128);
    expect(fake.auditLog.create).toHaveBeenCalledOnce();
  });
});

describe("Locations DAL — RBAC", () => {
  it("allows Staff to create (location:manage)", async () => {
    const fake = seed();
    const created = await createLocation(
      { name: "front desk" },
      { user: staffA, prisma: asPrisma(fake) },
    );
    expect(created.name).toBe("front desk");
  });

  it("allows Admin to create (location:manage)", async () => {
    const fake = seed();
    const created = await createLocation(
      { name: "back office" },
      { user: adminA, prisma: asPrisma(fake) },
    );
    expect(created.name).toBe("back office");
  });

  it("DENIES a non-Staff (DEFAULT) role from managing locations", async () => {
    const fake = seed();
    await expect(
      createLocation(
        { name: "x" },
        { user: defaultA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      listLocations({ user: defaultA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a mutation when no session resolves (UnauthorizedError)", async () => {
    __setTestCurrentUser(null);
    const fake = seed();
    await expect(
      createLocation({ name: "x" }, { prisma: asPrisma(fake) }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("Locations DAL — Zod validation", () => {
  it("rejects an out-of-range latitude (> 90)", async () => {
    const fake = seed();
    await expect(
      createLocation(
        { name: "bad", latitude: 91, longitude: 0 },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects an out-of-range longitude (< −180)", async () => {
    const fake = seed();
    await expect(
      createLocation(
        { name: "bad", latitude: 0, longitude: -181 },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a coordinate given without its pair", async () => {
    const fake = seed();
    await expect(
      createLocation(
        { name: "half", latitude: 10 },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects an empty name", async () => {
    const fake = seed();
    await expect(
      createLocation(
        { name: "   " },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects out-of-range coordinates on update too", async () => {
    const fake = seed();
    await expect(
      updateLocation(
        "locA",
        { latitude: -90.5, longitude: 10 },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
