import { describe, expect, it } from "vitest";

import {
  registerPushTokenSchema,
  revokePushTokenSchema,
} from "@/lib/schemas/push-token";

describe("registerPushTokenSchema", () => {
  // Deliberately low-entropy dummy value so secret scanners don't flag it.
  const valid = { platform: "ANDROID", token: "unit-test-dummy-device-token" };

  it("accepts a valid registration", () => {
    expect(registerPushTokenSchema.parse(valid)).toEqual(valid);
  });

  it("accepts each supported platform", () => {
    for (const platform of ["ANDROID", "IOS", "WEB"]) {
      expect(registerPushTokenSchema.parse({ ...valid, platform })).toEqual({
        ...valid,
        platform,
      });
    }
  });

  it("rejects an unknown platform", () => {
    expect(
      registerPushTokenSchema.safeParse({ ...valid, platform: "BLACKBERRY" })
        .success,
    ).toBe(false);
  });

  it("rejects an empty or oversized token", () => {
    expect(
      registerPushTokenSchema.safeParse({ ...valid, token: "" }).success,
    ).toBe(false);
    expect(
      registerPushTokenSchema.safeParse({ ...valid, token: "x".repeat(4097) })
        .success,
    ).toBe(false);
  });

  it("is strict — unknown keys are rejected", () => {
    expect(
      registerPushTokenSchema.safeParse({ ...valid, userId: "someone-else" })
        .success,
    ).toBe(false);
  });
});

describe("revokePushTokenSchema", () => {
  it("accepts a bare token and rejects extras/empties", () => {
    expect(revokePushTokenSchema.parse({ token: "t1" })).toEqual({ token: "t1" });
    expect(revokePushTokenSchema.safeParse({ token: "" }).success).toBe(false);
    expect(
      revokePushTokenSchema.safeParse({ token: "t1", platform: "IOS" }).success,
    ).toBe(false);
  });
});
