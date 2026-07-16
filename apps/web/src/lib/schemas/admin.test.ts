import { describe, expect, it } from "vitest";

import { createTenantSchema, setTenantDisabledSchema, updateTenantSchema } from "./admin";

/** SuperAdmin console input contracts (issue #17). */

describe("createTenantSchema", () => {
  it("accepts a valid tenant and defaults plan to free", () => {
    const r = createTenantSchema.safeParse({ slug: "acme-co", displayName: "Acme" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.plan).toBe("free");
  });
  it("rejects bad slugs, unknown plans, and extra keys", () => {
    expect(createTenantSchema.safeParse({ slug: "Acme Co", displayName: "x" }).success).toBe(false);
    expect(createTenantSchema.safeParse({ slug: "-bad", displayName: "x" }).success).toBe(false);
    expect(createTenantSchema.safeParse({ slug: "ok", displayName: "x", plan: "ultra" }).success).toBe(false);
    expect(createTenantSchema.safeParse({ slug: "ok", displayName: "x", evil: 1 }).success).toBe(false);
  });
  it("validates an optional host as a bare hostname", () => {
    expect(createTenantSchema.safeParse({ slug: "ok", displayName: "x", host: "lost.acme.com" }).success).toBe(true);
    expect(createTenantSchema.safeParse({ slug: "ok", displayName: "x", host: "https://acme.com" }).success).toBe(false);
  });
});

describe("updateTenantSchema", () => {
  it("accepts partial patches incl. clearing host + known flags", () => {
    expect(updateTenantSchema.safeParse({ plan: "pro" }).success).toBe(true);
    expect(updateTenantSchema.safeParse({ host: null }).success).toBe(true);
    expect(updateTenantSchema.safeParse({ featureFlags: { trackers: true } }).success).toBe(true);
  });
  it("rejects empty patches, unknown flags, and unknown keys", () => {
    expect(updateTenantSchema.safeParse({}).success).toBe(false);
    expect(updateTenantSchema.safeParse({ featureFlags: { wormhole: true } }).success).toBe(false);
    expect(updateTenantSchema.safeParse({ slug: "changed" }).success).toBe(false);
  });
});

describe("setTenantDisabledSchema", () => {
  it("requires a boolean", () => {
    expect(setTenantDisabledSchema.safeParse({ disabled: true }).success).toBe(true);
    expect(setTenantDisabledSchema.safeParse({ disabled: "yes" }).success).toBe(false);
  });
});
