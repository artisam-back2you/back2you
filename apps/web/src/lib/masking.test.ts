import { describe, expect, it } from "vitest";

import {
  CONFIDENCE,
  categoryIcon,
  formatFoundDate,
  headerAccent,
  isSafeMaskedMatch,
} from "./masking";
import type { MaskedMatch } from "@/lib/search";

/**
 * Masked-match presentation (issue #10). Confirms the UI layer only ever styles
 * the already-masked fields and never widens the projection.
 */

const match: MaskedMatch = {
  ref: "M-ABC1234",
  confidence: "likely",
  similarity: 0.9,
  category: "wallet",
  area: "Front Desk",
  foundAt: "2026-07-15",
};

describe("confidence presentation", () => {
  it("labels likely and possible with distinct chips/icons", () => {
    expect(CONFIDENCE.likely.label).toBe("Likely match");
    expect(CONFIDENCE.possible.label).toBe("Possible match");
    expect(CONFIDENCE.likely.chip).not.toBe(CONFIDENCE.possible.chip);
  });
});

describe("category presentation", () => {
  it("maps known categories to icons and falls back for unknown", () => {
    expect(categoryIcon("wallet")).toBe("wallet");
    expect(categoryIcon("BACKPACK")).toBe("backpack");
    expect(categoryIcon("something-odd")).toBe("inventory_2");
  });

  it("headerAccent is deterministic per category", () => {
    expect(headerAccent("wallet")).toBe(headerAccent("wallet"));
  });
});

describe("formatFoundDate", () => {
  it("formats a day-precision ISO date", () => {
    expect(formatFoundDate("2026-07-15")).toBe("July 15, 2026");
  });
  it("passes through an unparseable value", () => {
    expect(formatFoundDate("not-a-date")).toBe("not-a-date");
  });
});

describe("isSafeMaskedMatch — privacy guard", () => {
  it("accepts a clean masked match", () => {
    expect(isSafeMaskedMatch(match)).toBe(true);
    // The allowed key set is exactly the masked projection.
    expect(Object.keys(match).sort()).toEqual(
      ["area", "category", "confidence", "foundAt", "ref", "similarity"].sort(),
    );
  });

  it("rejects any object that smuggled in a forbidden field", () => {
    for (const bad of ["name", "id", "itemId", "photoUrl", "url", "room", "description"]) {
      expect(
        isSafeMaskedMatch({ ...match, [bad]: "leak" } as unknown as MaskedMatch),
      ).toBe(false);
    }
  });
});
