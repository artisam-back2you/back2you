import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { getMyTenantBranding, updateMyTenantBranding } from "./tenants";

/**
 * Tenant branding DAL (issue #15): own-tenant-only writes, RBAC (`branding:edit`,
 * Admin+), the WCAG-AA contrast gate, and auditing — all against a fake Prisma +
 * injected context (no DB, no Redis: `invalidateTenantBranding` no-ops without
 * `REDIS_URL`).
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const superAdmin: AuthUser = { userId: "su", role: Role.SUPER_ADMIN, tenantId: null };

function seed() {
  const fake = makeFakePrisma({});
  const tenants: Row[] = [
    { id: "A", slug: "acme", displayName: "Acme", brandColors: null, logoUrl: null, fontFamily: null, disabledAt: null },
    { id: "B", slug: "other", displayName: "Other", brandColors: null, logoUrl: null, fontFamily: null, disabledAt: null },
  ];
  fake.tenant.rows.push(...tenants);
  return fake;
}

describe("getMyTenantBranding", () => {
  it("returns the caller's own branding", async () => {
    const fake = seed();
    const b = await getMyTenantBranding({ user: adminA, prisma: asPrisma(fake) });
    expect(b.displayName).toBe("Acme");
    expect(b.brandColors).toBeNull();
  });
  it("denies a non-Admin (Staff)", async () => {
    const fake = seed();
    await expect(getMyTenantBranding({ user: staffA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
  it("bounces a null-tenant SuperAdmin", async () => {
    const fake = seed();
    await expect(getMyTenantBranding({ user: superAdmin, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe("updateMyTenantBranding", () => {
  it("updates own branding, persists source colors, and audits", async () => {
    const fake = seed();
    const out = await updateMyTenantBranding(
      "A",
      { displayName: "Acme Lost & Found", brandColors: { primary: "#003d9b" }, fontFamily: "Roboto" },
      { user: adminA, prisma: asPrisma(fake) },
    );
    expect(out.displayName).toBe("Acme Lost & Found");
    expect(out.brandColors).toEqual({ primary: "#003d9b" });
    expect(out.fontFamily).toBe("Roboto");
    // the row was mutated and the change audited
    expect(fake.tenant.rows.find((r) => r.id === "A")!.displayName).toBe("Acme Lost & Found");
    expect(fake.auditLog.rows.some((r) => r.action === "tenant.branding.update")).toBe(true);
  });

  it("rejects source colors that fail WCAG AA contrast (pastel primary)", async () => {
    const fake = seed();
    await expect(
      updateMyTenantBranding("A", { brandColors: { primary: "#ffeb82" } }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
    // nothing persisted
    expect(fake.tenant.rows.find((r) => r.id === "A")!.brandColors).toBeNull();
  });

  it("treats a foreign path id as NotFound (no cross-tenant write / oracle)", async () => {
    const fake = seed();
    await expect(
      updateMyTenantBranding("B", { displayName: "hijack" }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.tenant.rows.find((r) => r.id === "B")!.displayName).toBe("Other");
  });

  it("denies Staff and rejects an empty/invalid patch", async () => {
    const fake = seed();
    await expect(
      updateMyTenantBranding("A", { displayName: "x" }, { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateMyTenantBranding("A", {}, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateMyTenantBranding("A", { slug: "evil" }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
