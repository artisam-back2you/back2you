import { describe, expect, it } from "vitest";

import { brandColorsSchema, updateBrandingSchema } from "./tenant";

/** Tenant branding input contract (issue #15). */

describe("brandColorsSchema", () => {
  it("accepts primary alone and the full trio", () => {
    expect(brandColorsSchema.safeParse({ primary: "#003d9b" }).success).toBe(true);
    expect(
      brandColorsSchema.safeParse({ primary: "#003d9b", secondary: "#006c47", tertiary: "#7b2600" }).success,
    ).toBe(true);
  });
  it("requires a valid hex primary and rejects unknown keys", () => {
    expect(brandColorsSchema.safeParse({ primary: "blue" }).success).toBe(false);
    expect(brandColorsSchema.safeParse({ secondary: "#006c47" }).success).toBe(false);
    expect(brandColorsSchema.safeParse({ primary: "#003d9b", neutral: "#000000" }).success).toBe(false);
  });
});

describe("updateBrandingSchema", () => {
  it("accepts a partial patch", () => {
    expect(updateBrandingSchema.safeParse({ displayName: "Acme Lost & Found" }).success).toBe(true);
    expect(updateBrandingSchema.safeParse({ fontFamily: "Roboto" }).success).toBe(true);
    expect(updateBrandingSchema.safeParse({ logoUrl: null }).success).toBe(true);
  });
  it("rejects an empty patch and unknown/protected fields", () => {
    expect(updateBrandingSchema.safeParse({}).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ slug: "evil" }).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ settings: {} }).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ disabledAt: null }).success).toBe(false);
  });
  it("rejects a font outside the allowlist", () => {
    expect(updateBrandingSchema.safeParse({ fontFamily: "Comic Sans" }).success).toBe(false);
  });
  it("rejects a dangerous logo URL, accepts https or same-origin path", () => {
    expect(updateBrandingSchema.safeParse({ logoUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ logoUrl: "data:image/svg+xml,<svg/>" }).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ logoUrl: "http://insecure.example/logo.png" }).success).toBe(false);
    expect(updateBrandingSchema.safeParse({ logoUrl: "https://cdn.example/logo.svg" }).success).toBe(true);
    expect(updateBrandingSchema.safeParse({ logoUrl: "/uploads/logo.png" }).success).toBe(true);
  });
});
