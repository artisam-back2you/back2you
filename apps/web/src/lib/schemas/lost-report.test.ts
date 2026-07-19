import { describe, expect, it } from "vitest";

import { createLostReportSchema } from "./lost-report";

describe("createLostReportSchema", () => {
  const valid = { category: "Water bottle", description: "Blue metal bottle with a sticker" };

  it("accepts a valid report (contact + notify optional)", () => {
    expect(createLostReportSchema.safeParse(valid).success).toBe(true);
    expect(
      createLostReportSchema.safeParse({ ...valid, contact: "me@example.com", notifyOptIn: true }).success,
    ).toBe(true);
  });

  it("requires a category and a describable description", () => {
    expect(createLostReportSchema.safeParse({ ...valid, category: "" }).success).toBe(false);
    expect(createLostReportSchema.safeParse({ ...valid, description: "hi" }).success).toBe(false);
  });

  it("is strict — unknown keys rejected (no tenantId/status smuggling)", () => {
    expect(createLostReportSchema.safeParse({ ...valid, tenantId: "x" }).success).toBe(false);
    expect(createLostReportSchema.safeParse({ ...valid, status: "MATCHED" }).success).toBe(false);
  });
});
