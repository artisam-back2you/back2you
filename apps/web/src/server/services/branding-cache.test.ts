import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import {
  getTenantBranding,
  invalidateTenantBranding,
  type BrandingCacheStore,
} from "./branding-cache";

/**
 * Tenant branding cache (issue #15): read-through Redis, invalidate-on-write, and
 * fail-open when Redis misbehaves. The store is injected; Prisma is a fake.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

function seedTenant(over: Partial<Row> = {}) {
  const fake = makeFakePrisma({});
  fake.tenant.rows.push({
    id: "A", slug: "acme", displayName: "Acme", brandColors: { primary: "#003d9b" },
    logoUrl: null, fontFamily: null, disabledAt: null, ...over,
  });
  return fake;
}

/** A minimal in-memory store implementing the cache's Redis surface. */
function memStore(): BrandingCacheStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: vi.fn(async (k: string) => map.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void map.set(k, v)),
    del: vi.fn(async (k: string) => void map.delete(k)),
  };
}

describe("getTenantBranding", () => {
  it("reads through to the DB on a miss and populates the cache", async () => {
    const fake = seedTenant();
    const store = memStore();
    const b = await getTenantBranding("A", { prisma: asPrisma(fake), store });
    expect(b?.displayName).toBe("Acme");
    expect(b?.brandColors).toEqual({ primary: "#003d9b" });
    // cache now warm
    expect(store.map.has("b2y:branding:A")).toBe(true);
    expect(store.get).toHaveBeenCalled();
  });

  it("serves a cache hit without touching the DB", async () => {
    const fake = seedTenant();
    const findFirst = fake.tenant.findFirst;
    const store = memStore();
    store.map.set("b2y:branding:A", JSON.stringify({ displayName: "Cached", brandColors: null, logoUrl: null, fontFamily: null }));
    const b = await getTenantBranding("A", { prisma: asPrisma(fake), store });
    expect(b?.displayName).toBe("Cached");
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("fails open to a DB read when the store throws", async () => {
    const fake = seedTenant();
    const store: BrandingCacheStore = {
      get: vi.fn(async () => { throw new Error("redis down"); }),
      set: vi.fn(async () => { throw new Error("redis down"); }),
      del: vi.fn(async () => {}),
    };
    const b = await getTenantBranding("A", { prisma: asPrisma(fake), store });
    expect(b?.displayName).toBe("Acme"); // DB fallback still works
  });

  it("works with no store at all (cache disabled)", async () => {
    const fake = seedTenant();
    const b = await getTenantBranding("A", { prisma: asPrisma(fake), store: null });
    expect(b?.displayName).toBe("Acme");
  });

  it("returns null for an unknown or disabled tenant", async () => {
    const fake = seedTenant({ disabledAt: new Date() });
    const b = await getTenantBranding("A", { prisma: asPrisma(fake), store: null });
    expect(b).toBeNull();
  });
});

describe("invalidateTenantBranding", () => {
  it("deletes the cached key", async () => {
    const store = memStore();
    store.map.set("b2y:branding:A", "{}");
    await invalidateTenantBranding("A", { store });
    expect(store.map.has("b2y:branding:A")).toBe(false);
    expect(store.del).toHaveBeenCalledWith("b2y:branding:A");
  });
  it("is a no-op (never throws) with no store", async () => {
    await expect(invalidateTenantBranding("A", { store: null })).resolves.toBeUndefined();
  });
});
