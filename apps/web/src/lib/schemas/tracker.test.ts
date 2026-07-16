import { describe, expect, it } from "vitest";

import { issueBatchSchema, linkTrackerSchema, registerTrackerSchema } from "./tracker";

/** Tracker input contracts (issue #12). */

describe("issueBatchSchema", () => {
  it("accepts a bounded quantity", () => {
    expect(issueBatchSchema.safeParse({ quantity: 10 }).success).toBe(true);
    expect(issueBatchSchema.safeParse({ quantity: 500, note: "lobby" }).success).toBe(true);
  });
  it("rejects out-of-range, non-int, and unknown keys", () => {
    expect(issueBatchSchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(issueBatchSchema.safeParse({ quantity: 501 }).success).toBe(false);
    expect(issueBatchSchema.safeParse({ quantity: 1.5 }).success).toBe(false);
    expect(issueBatchSchema.safeParse({ quantity: 5, tenantId: "x" }).success).toBe(false);
  });
});

describe("registerTrackerSchema", () => {
  it("accepts an empty body or an optional label", () => {
    expect(registerTrackerSchema.safeParse({}).success).toBe(true);
    expect(registerTrackerSchema.safeParse({ itemLabel: "Blue backpack" }).success).toBe(true);
  });
});

describe("linkTrackerSchema", () => {
  it("requires an itemId and rejects extras", () => {
    expect(linkTrackerSchema.safeParse({ itemId: "abc" }).success).toBe(true);
    expect(linkTrackerSchema.safeParse({}).success).toBe(false);
    expect(linkTrackerSchema.safeParse({ itemId: "abc", status: "RECOVERED" }).success).toBe(false);
  });
});
