import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { createTenantUser, listTenantUsers, updateTenantUser } from "./users";

/**
 * Tenant user-management DAL (issue #45): `user:manage` gating, own-tenant
 * isolation, unique username, the last-admin lockout guard, and the invariant
 * that a password hash is never returned — all against a fake Prisma + injected
 * context (no DB).
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const defaultA: AuthUser = { userId: "def-a", role: Role.DEFAULT, tenantId: "A" };
const superAdmin: AuthUser = { userId: "su", role: Role.SUPER_ADMIN, tenantId: null };

function seed() {
  const fake = makeFakePrisma({});
  const users: Row[] = [
    { id: "admin-a", tenantId: "A", username: "admin", name: "Admin A", email: null, role: "ADMIN", isActive: true, lastLoginAt: null, createdAt: new Date("2026-01-01"), passwordHash: "hash-a" },
    { id: "admin-a2", tenantId: "A", username: "admin2", name: "Admin Two", email: null, role: "ADMIN", isActive: true, lastLoginAt: null, createdAt: new Date("2026-01-02"), passwordHash: "hash-a2" },
    { id: "staff-a", tenantId: "A", username: "staffer", name: "Staff A", email: null, role: "STAFF", isActive: true, lastLoginAt: null, createdAt: new Date("2026-01-03"), passwordHash: "hash-s" },
    { id: "user-b", tenantId: "B", username: "bob", name: "Bob B", email: null, role: "STAFF", isActive: true, lastLoginAt: null, createdAt: new Date("2026-01-04"), passwordHash: "hash-b" },
  ];
  fake.user.rows.push(...users);
  return fake;
}

describe("listTenantUsers", () => {
  it("returns only the caller's tenant users and NEVER a password hash", async () => {
    const fake = seed();
    const rows = await listTenantUsers({ user: adminA, prisma: asPrisma(fake) });
    expect(rows.map((u) => u.id).sort()).toEqual(["admin-a", "admin-a2", "staff-a"]);
    for (const u of rows) expect(u).not.toHaveProperty("passwordHash");
  });

  it("denies Staff and Default (user:manage)", async () => {
    const fake = seed();
    await expect(listTenantUsers({ user: staffA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listTenantUsers({ user: defaultA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("bounces a SuperAdmin (no own tenant here)", async () => {
    const fake = seed();
    await expect(listTenantUsers({ user: superAdmin, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("createTenantUser", () => {
  it("creates a user in the caller's tenant (hashed, no hash returned)", async () => {
    const fake = seed();
    const created = await createTenantUser(
      { username: "newbie", name: "New Bie", role: "STAFF", tempPassword: "a-strong-temp-pass" },
      { user: adminA, prisma: asPrisma(fake) },
    );
    expect(created.username).toBe("newbie");
    expect(created.role).toBe("STAFF");
    expect(created).not.toHaveProperty("passwordHash");
    const stored = fake.user.rows.find((r) => r.username === "newbie");
    expect(stored?.tenantId).toBe("A"); // tenant injected by scoped()
    expect(typeof stored?.passwordHash).toBe("string");
    expect(stored?.passwordHash).not.toBe("a-strong-temp-pass"); // hashed, not plaintext
  });

  it("rejects a duplicate username within the tenant", async () => {
    const fake = seed();
    await expect(
      createTenantUser(
        { username: "admin", name: "Dup", role: "STAFF", tempPassword: "a-strong-temp-pass" },
        { user: adminA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("denies Staff", async () => {
    const fake = seed();
    await expect(
      createTenantUser(
        { username: "x", name: "X", role: "STAFF", tempPassword: "a-strong-temp-pass" },
        { user: staffA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("updateTenantUser", () => {
  it("changes a role and deactivates within the tenant", async () => {
    const fake = seed();
    const promoted = await updateTenantUser("staff-a", { role: "ADMIN" }, { user: adminA, prisma: asPrisma(fake) });
    expect(promoted.role).toBe("ADMIN");
    const off = await updateTenantUser("staff-a", { isActive: false }, { user: adminA, prisma: asPrisma(fake) });
    expect(off.isActive).toBe(false);
  });

  it("resolves a foreign-tenant id to NotFound (no cross-tenant oracle)", async () => {
    const fake = seed();
    await expect(
      updateTenantUser("user-b", { role: "ADMIN" }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses to remove the LAST active admin (demote or deactivate)", async () => {
    // Tenant with a single active admin.
    const fake = makeFakePrisma({});
    fake.user.rows.push(
      { id: "solo", tenantId: "A", username: "solo", name: "Solo Admin", email: null, role: "ADMIN", isActive: true, lastLoginAt: null, createdAt: new Date(), passwordHash: "h" },
      { id: "st", tenantId: "A", username: "st", name: "Staffer", email: null, role: "STAFF", isActive: true, lastLoginAt: null, createdAt: new Date(), passwordHash: "h" },
    );
    const solo: AuthUser = { userId: "solo", role: Role.ADMIN, tenantId: "A" };
    await expect(
      updateTenantUser("solo", { role: "STAFF" }, { user: solo, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateTenantUser("solo", { isActive: false }, { user: solo, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("allows demoting an admin when another active admin remains", async () => {
    const fake = seed(); // tenant A has admin-a + admin-a2
    const demoted = await updateTenantUser("admin-a2", { role: "STAFF" }, { user: adminA, prisma: asPrisma(fake) });
    expect(demoted.role).toBe("STAFF");
  });

  it("denies Default", async () => {
    const fake = seed();
    await expect(
      updateTenantUser("staff-a", { role: "ADMIN" }, { user: defaultA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
