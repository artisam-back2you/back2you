import { describe, expect, it } from "vitest";

import {
  ITEM_STATUSES,
  allowedTransitions,
  canTransition,
  isItemStatus,
  type ItemStatusValue,
} from "./item-status";

/**
 * Item status state machine (SPEC §5.1, issue #8). This is the ISOMORPHIC source
 * of truth the DAL enforces and the UI mirrors — so the rules are pinned here
 * independently of any server code.
 */

describe("isItemStatus", () => {
  it("accepts every declared status", () => {
    for (const s of ITEM_STATUSES) expect(isItemStatus(s)).toBe(true);
  });

  it("rejects unknown / non-string values", () => {
    expect(isItemStatus("LOST")).toBe(false);
    expect(isItemStatus("available")).toBe(false); // case-sensitive
    expect(isItemStatus(undefined)).toBe(false);
    expect(isItemStatus(42)).toBe(false);
  });
});

describe("canTransition", () => {
  it("treats a no-op (from === to) as legal (idempotent PATCH)", () => {
    for (const s of ITEM_STATUSES) expect(canTransition(s, s)).toBe(true);
  });

  it("allows the SPEC §5.1 forward transitions", () => {
    expect(canTransition("AVAILABLE", "PENDING_CLAIM")).toBe(true);
    expect(canTransition("PENDING_CLAIM", "AVAILABLE")).toBe(true); // claim rejected
    expect(canTransition("AVAILABLE", "RETURNED")).toBe(true);
    expect(canTransition("PENDING_CLAIM", "RETURNED")).toBe(true);
    expect(canTransition("AVAILABLE", "DISPOSED")).toBe(true);
    expect(canTransition("RETURNED", "ARCHIVED")).toBe(true);
    expect(canTransition("DISPOSED", "ARCHIVED")).toBe(true);
  });

  it("rejects illegal transitions", () => {
    // Terminal states cannot re-open.
    expect(canTransition("ARCHIVED", "AVAILABLE")).toBe(false);
    expect(canTransition("RETURNED", "AVAILABLE")).toBe(false);
    expect(canTransition("RETURNED", "PENDING_CLAIM")).toBe(false);
    expect(canTransition("DISPOSED", "RETURNED")).toBe(false);
  });

  it("ARCHIVED is terminal — no legal onward transition", () => {
    expect(allowedTransitions("ARCHIVED")).toEqual([]);
  });

  it("every allowed transition is itself a valid status", () => {
    for (const from of ITEM_STATUSES) {
      for (const to of allowedTransitions(from)) {
        expect(ITEM_STATUSES).toContain(to as ItemStatusValue);
        expect(canTransition(from, to)).toBe(true);
      }
    }
  });
});
