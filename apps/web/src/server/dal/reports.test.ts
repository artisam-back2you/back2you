import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { __clearTestCurrentUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ForbiddenError } from "./errors";
import { claimsReport, inventoryReport, listAuditLog } from "./reports";

/**
 * Reports DAL (issue #16): RBAC gating (reports:view / audit:read) and tenant
 * isolation. The aggregation math itself is covered in `lib/reports.test.ts`.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;
const adminA: AuthUser = { userId: "admin-a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const defaultA: AuthUser = { userId: "u", role: Role.DEFAULT, tenantId: "A" };

function item(id: string, tenantId: string, status = "AVAILABLE"): Row {
  return { id, tenantId, name: id, category: "bag", status, locationId: null, foundAt: new Date(), updatedAt: new Date() };
}

afterEach(() => __clearTestCurrentUser());

describe("inventoryReport", () => {
  it("counts only the caller's tenant and requires reports:view", async () => {
    const fake = makeFakePrisma({ items: [item("a1", "A"), item("a2", "A"), item("b1", "B")] });
    const r = await inventoryReport({ user: staffA, prisma: asPrisma(fake) });
    expect(r.total).toBe(2); // tenant A only
  });

  it("DENIES a Default user (ForbiddenError)", async () => {
    const fake = makeFakePrisma({ items: [item("a1", "A")] });
    await expect(inventoryReport({ user: defaultA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("claimsReport", () => {
  it("aggregates the caller's tenant claims for Staff", async () => {
    const fake = makeFakePrisma({});
    fake.claim.rows.push(
      { id: "c1", tenantId: "A", status: "COLLECTED", createdAt: new Date(Date.now() - 3600_000), collectedAt: new Date() },
      { id: "c2", tenantId: "B", status: "COLLECTED", createdAt: new Date(), collectedAt: new Date() },
    );
    const r = await claimsReport({ user: staffA, prisma: asPrisma(fake) });
    expect(r.total).toBe(1); // tenant A only
    expect(r.collected).toBe(1);
  });
});

describe("listAuditLog", () => {
  function seedAudit(fake: ReturnType<typeof makeFakePrisma>) {
    fake.auditLog.rows.push({
      id: "au1", tenantId: "A", action: "item.delete", entityType: "Item", entityId: "i1",
      diff: { status: "ARCHIVED" }, ip: "1.2.3.4", userAgent: "test", createdAt: new Date(),
      actor: { name: "Admin A" },
    });
  }

  it("returns audit entries for an Admin (audit:read)", async () => {
    const fake = makeFakePrisma({});
    seedAudit(fake);
    const rows = await listAuditLog({}, { user: adminA, prisma: asPrisma(fake) });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actorName).toBe("Admin A");
    expect(rows[0]!.ip).toBe("1.2.3.4");
  });

  it("DENIES a Staff user — audit is Admin only (ForbiddenError)", async () => {
    const fake = makeFakePrisma({});
    seedAudit(fake);
    await expect(listAuditLog({}, { user: staffA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
