import { describe, expect, it } from "vitest";

import {
  actionLegalFrom,
  canApplyAction,
  canTransitionTracker,
  formatTrackerCode,
  isTrackerCode,
  normalizeTrackerCode,
  TRACKER_ACTIONS,
} from "./tracker-status";

/** Tracker lifecycle + code format (issue #12). */

describe("canTransitionTracker", () => {
  it("allows the registration + loss + recovery cycle", () => {
    expect(canTransitionTracker("UNREGISTERED", "ACTIVE")).toBe(true);
    expect(canTransitionTracker("ACTIVE", "REPORTED_LOST")).toBe(true);
    expect(canTransitionTracker("REPORTED_LOST", "RECOVERED")).toBe(true);
    expect(canTransitionTracker("ACTIVE", "RECOVERED")).toBe(true);
    expect(canTransitionTracker("REPORTED_LOST", "ACTIVE")).toBe(true);
    expect(canTransitionTracker("RECOVERED", "REPORTED_LOST")).toBe(true);
  });
  it("rejects illegal jumps and same-state", () => {
    expect(canTransitionTracker("UNREGISTERED", "RECOVERED")).toBe(false);
    expect(canTransitionTracker("UNREGISTERED", "REPORTED_LOST")).toBe(false);
    expect(canTransitionTracker("ACTIVE", "ACTIVE")).toBe(false);
    expect(canTransitionTracker("ACTIVE", "UNREGISTERED")).toBe(false);
  });
  it("DISABLED is terminal, reachable from any live state", () => {
    for (const s of ["UNREGISTERED", "ACTIVE", "REPORTED_LOST", "RECOVERED"] as const) {
      expect(canTransitionTracker(s, "DISABLED")).toBe(true);
    }
    expect(canTransitionTracker("DISABLED", "ACTIVE")).toBe(false);
  });
});

describe("actionLegalFrom", () => {
  it("register only from UNREGISTERED", () => {
    expect(actionLegalFrom("register")).toEqual(["UNREGISTERED"]);
  });
  it("recover from ACTIVE or REPORTED_LOST", () => {
    expect(actionLegalFrom("recover").sort()).toEqual(["ACTIVE", "REPORTED_LOST"]);
  });
  it("canApplyAction gates by current state", () => {
    expect(canApplyAction("register", "UNREGISTERED")).toBe(true);
    expect(canApplyAction("register", "ACTIVE")).toBe(false);
    expect(canApplyAction("markFound", "REPORTED_LOST")).toBe(true);
    expect(canApplyAction("recover", "UNREGISTERED")).toBe(false);
  });
  it("every action maps to a status", () => {
    expect(TRACKER_ACTIONS.register).toBe("ACTIVE");
    expect(TRACKER_ACTIONS.recover).toBe("RECOVERED");
  });
});

describe("tracker code format", () => {
  it("formats 6 chars as B2Y-XXXX-XX", () => {
    expect(formatTrackerCode("ABCD12")).toBe("B2Y-ABCD-12");
    expect(formatTrackerCode("abcd12")).toBe("B2Y-ABCD-12");
  });
  it("validates canonical codes and rejects junk / ambiguous glyphs", () => {
    expect(isTrackerCode("B2Y-ABCD-12")).toBe(true);
    expect(isTrackerCode("B2Y-abcd-12")).toBe(false); // must be uppercase
    expect(isTrackerCode("B2Y-ABCI-12")).toBe(false); // 'I' not in alphabet
    expect(isTrackerCode("B2Y-ABCO-12")).toBe(false); // 'O' not in alphabet
    expect(isTrackerCode("CLM-ABCD-12")).toBe(false);
    expect(isTrackerCode("B2Y-ABC-12")).toBe(false);
  });
  it("normalizes input (trim + uppercase) or returns null", () => {
    expect(normalizeTrackerCode("  b2y-abcd-12 ")).toBe("B2Y-ABCD-12");
    expect(normalizeTrackerCode("nope")).toBeNull();
  });
});
