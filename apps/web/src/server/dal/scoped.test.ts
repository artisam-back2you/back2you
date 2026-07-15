import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { scoped } from "./scoped";
import { TenantScopeError } from "./errors";

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

describe("scoped() — tenant injection by construction", () => {
  it("injects tenantId into a read `where`", async () => {
    const fake = makeFakePrisma();
    await scoped(asPrisma(fake), { tenantId: "A" }).item.findMany({
      where: { status: "AVAILABLE" },
    });
    expect(fake.item.findMany).toHaveBeenCalledWith({
      where: { status: "AVAILABLE", tenantId: "A" },
    });
  });

  it("injects tenantId even when no `where` is supplied", async () => {
    const fake = makeFakePrisma();
    await scoped(asPrisma(fake), { tenantId: "A" }).item.findMany();
    expect(fake.item.findMany).toHaveBeenCalledWith({ where: { tenantId: "A" } });
  });

  it("OVERRIDES a caller-supplied tenantId in `where` (cannot be spoofed)", async () => {
    const fake = makeFakePrisma();
    await scoped(asPrisma(fake), { tenantId: "A" }).item.findMany({
      where: { tenantId: "B" },
    });
    const arg = fake.item.findMany.mock.calls[0]![0] as {
      where: { tenantId: string };
    };
    expect(arg.where.tenantId).toBe("A");
  });

  it("injects tenantId into create `data` and overrides a spoofed one", async () => {
    const fake = makeFakePrisma();
    const db = scoped(asPrisma(fake), { tenantId: "A" });
    // Partial data is fine here — we only assert the proxy's tenant injection.
    await db.item.create({ data: { name: "x", tenantId: "B" } } as unknown as Parameters<
      typeof db.item.create
    >[0]);
    const arg = fake.item.create.mock.calls[0]![0] as {
      data: { tenantId: string };
    };
    expect(arg.data.tenantId).toBe("A");
  });

  it("narrows findUnique / update / delete by tenant (no cross-tenant reach)", async () => {
    const fake = makeFakePrisma();
    const db = scoped(asPrisma(fake), { tenantId: "A" });

    await db.item.findUnique({ where: { id: "i1" } });
    expect(fake.item.findUnique).toHaveBeenCalledWith({
      where: { id: "i1", tenantId: "A" },
    });

    await db.item.updateMany({ where: { id: "i1" }, data: { name: "y" } });
    expect(fake.item.updateMany).toHaveBeenCalledWith({
      where: { id: "i1", tenantId: "A" },
      data: { name: "y" },
    });

    await db.item.deleteMany({ where: { id: "i1" } });
    expect(fake.item.deleteMany).toHaveBeenCalledWith({
      where: { id: "i1", tenantId: "A" },
    });
  });

  it("throws TenantScopeError for a null-tenant (SuperAdmin) context", () => {
    const fake = makeFakePrisma();
    expect(() => scoped(asPrisma(fake), { tenantId: null })).toThrow(
      TenantScopeError,
    );
  });
});
