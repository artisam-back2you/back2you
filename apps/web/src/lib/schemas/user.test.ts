import { describe, expect, it } from "vitest";

import { createUserSchema, updateUserSchema } from "./user";

describe("createUserSchema", () => {
  const valid = {
    username: "jsmith",
    name: "Jane Smith",
    role: "STAFF" as const,
    tempPassword: "a-temp-passphrase",
  };

  it("accepts a valid payload (email optional)", () => {
    expect(createUserSchema.safeParse(valid).success).toBe(true);
    expect(createUserSchema.safeParse({ ...valid, email: "jane@example.com" }).success).toBe(true);
  });

  it("rejects SUPER_ADMIN (not an assignable role)", () => {
    expect(createUserSchema.safeParse({ ...valid, role: "SUPER_ADMIN" }).success).toBe(false);
  });

  it("rejects a short temp password and a short username", () => {
    expect(createUserSchema.safeParse({ ...valid, tempPassword: "short" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...valid, username: "ab" }).success).toBe(false);
  });

  it("is strict — unknown keys are rejected (no smuggling passwordHash/tenantId)", () => {
    expect(createUserSchema.safeParse({ ...valid, tenantId: "other" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...valid, passwordHash: "x" }).success).toBe(false);
  });
});

describe("updateUserSchema", () => {
  it("accepts partial updates", () => {
    expect(updateUserSchema.safeParse({ role: "ADMIN" }).success).toBe(true);
    expect(updateUserSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(updateUserSchema.safeParse({ email: null }).success).toBe(true);
  });

  it("rejects an empty patch and SUPER_ADMIN", () => {
    expect(updateUserSchema.safeParse({}).success).toBe(false);
    expect(updateUserSchema.safeParse({ role: "SUPER_ADMIN" }).success).toBe(false);
  });

  it("is strict about unknown keys", () => {
    expect(updateUserSchema.safeParse({ username: "renamed" }).success).toBe(false);
  });
});
