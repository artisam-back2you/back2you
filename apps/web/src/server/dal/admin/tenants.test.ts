import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import {
  adminCreateTenant,
  adminGetTenant,
  adminListTenants,
  adminSetTenantDisabled,
  adminUpdateTenant,
} from "./tenants";

/**
 * SuperAdmin tenant-management DAL (issue #17). The headline AC: ONLY a
 * SuperAdmin can reach these cross-tenant functions — Admin/Staff/Default are
 * denied. Plus provisioning, config-merge, and disable/enable. Fake Prisma +
 * injected context; no DB.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const superAdmin: AuthUser = { userId: "su", role: Role.SUPER_ADMIN, tenantId: null };
const adminA: AuthUser = { userId: "ad", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "st", role: Role.STAFF, tenantId: "A" };
const defaultA: AuthUser = { userId: "de", role: Role.DEFAULT, tenantId: "A" };

function seed(tenants: Row[] = []) {
  const f = makeFakePrisma({});
  f.tenant.rows.push(...tenants);
  return f;
}

function tenantRow(over: Partial<Row> = {}): Row {
  return {
    id: "A",
    slug: "acme",
    displayName: "Acme",
    host: null,
    brandColors: { primary: "#003d9b" },
    settings: { plan: "pro", featureFlags: { trackers: true }, officeHours: "9-5" },
    disabledAt: null,
    createdAt: new Date("2026-01-01"),
    ...over,
  };
}

describe("admin DAL is SuperAdmin-only (the security AC)", () => {
  it.each([
    ["Admin", adminA],
    ["Staff", staffA],
    ["Default", defaultA],
  ])("denies %s on every function", async (_label, user) => {
    const f = seed([tenantRow()]);
    const deps = { user, prisma: asPrisma(f) };
    await expect(adminListTenants(deps)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminGetTenant("A", deps)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminCreateTenant({ slug: "new", displayName: "N" }, deps)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminUpdateTenant("A", { plan: "free" }, deps)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminSetTenantDisabled("A", true, deps)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("adminListTenants / adminGetTenant", () => {
  it("lists all tenants with plan + flags projected from settings", async () => {
    const f = seed([tenantRow(), tenantRow({ id: "B", slug: "beta", settings: { plan: "free" }, disabledAt: new Date() })]);
    const list = await adminListTenants({ user: superAdmin, prisma: asPrisma(f) });
    expect(list).toHaveLength(2);
    const acme = list.find((t) => t.id === "A")!;
    expect(acme.plan).toBe("pro");
    expect(acme.featureFlags).toEqual({ trackers: true });
    expect(list.find((t) => t.id === "B")!.disabled).toBe(true);
  });
  it("detail includes usage counts", async () => {
    const f = seed([tenantRow()]);
    f.user.rows.push({ id: "u1", tenantId: "A" }, { id: "u2", tenantId: "A" }, { id: "u3", tenantId: "B" });
    f.item.rows.push({ id: "i1", tenantId: "A" });
    const detail = await adminGetTenant("A", { user: superAdmin, prisma: asPrisma(f) });
    expect(detail.userCount).toBe(2);
    expect(detail.itemCount).toBe(1);
  });
  it("unknown tenant is NotFound", async () => {
    const f = seed([]);
    await expect(adminGetTenant("nope", { user: superAdmin, prisma: asPrisma(f) })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("adminCreateTenant", () => {
  it("provisions a tenant with reference branding + default plan, audited", async () => {
    const f = seed([]);
    const t = await adminCreateTenant(
      { slug: "gamma", displayName: "Gamma Co", plan: "enterprise" },
      { user: superAdmin, prisma: asPrisma(f) },
    );
    expect(t.slug).toBe("gamma");
    expect(t.plan).toBe("enterprise");
    const row = f.tenant.rows.find((r) => r.slug === "gamma")!;
    expect(row.brandColors).toEqual({ primary: "#003d9b" });
    expect(f.auditLog.rows.some((r) => r.action === "tenant.create")).toBe(true);
  });
  it("rejects a duplicate slug", async () => {
    const f = seed([tenantRow({ slug: "acme" })]);
    await expect(
      adminCreateTenant({ slug: "acme", displayName: "Dup" }, { user: superAdmin, prisma: asPrisma(f) }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("adminUpdateTenant", () => {
  it("merges plan + flags into settings, preserving other keys", async () => {
    const f = seed([tenantRow()]);
    const t = await adminUpdateTenant(
      "A",
      { plan: "free", featureFlags: { messenger: true } },
      { user: superAdmin, prisma: asPrisma(f) },
    );
    expect(t.plan).toBe("free");
    // trackers flag preserved, messenger added
    expect(t.featureFlags).toEqual({ trackers: true, messenger: true });
    // non-ops setting preserved
    const row = f.tenant.rows.find((r) => r.id === "A")!;
    expect((row.settings as Record<string, unknown>).officeHours).toBe("9-5");
    expect(f.auditLog.rows.some((r) => r.action === "tenant.update")).toBe(true);
  });
});

describe("adminSetTenantDisabled", () => {
  it("disables then re-enables a tenant, audited", async () => {
    const f = seed([tenantRow()]);
    const off = await adminSetTenantDisabled("A", true, { user: superAdmin, prisma: asPrisma(f) });
    expect(off.disabled).toBe(true);
    const on = await adminSetTenantDisabled("A", false, { user: superAdmin, prisma: asPrisma(f) });
    expect(on.disabled).toBe(false);
    expect(f.auditLog.rows.filter((r) => String(r.action).startsWith("tenant.")).length).toBeGreaterThanOrEqual(2);
  });
});
