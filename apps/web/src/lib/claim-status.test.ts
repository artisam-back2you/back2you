import { describe, expect, it } from "vitest";

import {
  CLAIM_ACTIONS,
  CLAIM_STATUSES,
  allowedClaimTransitions,
  canTransitionClaim,
  isClaimAction,
  isClaimStatus,
  isTerminalClaim,
  itemStatusForClaim,
} from "./claim-status";

/** Claim state machine + item coupling (SPEC §5.1/§8.2, issue #11). */

describe("canTransitionClaim", () => {
  it("allows the happy path INITIATED→VERIFIED→APPROVED→COLLECTED", () => {
    expect(canTransitionClaim("INITIATED", "VERIFIED")).toBe(true);
    expect(canTransitionClaim("VERIFIED", "APPROVED")).toBe(true);
    expect(canTransitionClaim("APPROVED", "COLLECTED")).toBe(true);
  });

  it("allows reject/expire from any open state", () => {
    for (const s of ["INITIATED", "VERIFIED", "APPROVED"] as const) {
      expect(canTransitionClaim(s, "REJECTED")).toBe(true);
      expect(canTransitionClaim(s, "EXPIRED")).toBe(true);
    }
  });

  it("rejects skips and any move out of a terminal state", () => {
    expect(canTransitionClaim("INITIATED", "APPROVED")).toBe(false); // skip verify
    expect(canTransitionClaim("INITIATED", "COLLECTED")).toBe(false); // skip
    expect(canTransitionClaim("COLLECTED", "APPROVED")).toBe(false);
    expect(canTransitionClaim("REJECTED", "VERIFIED")).toBe(false);
    expect(canTransitionClaim("EXPIRED", "VERIFIED")).toBe(false);
  });

  it("treats a same-status move as NOT a legal transition", () => {
    expect(canTransitionClaim("INITIATED", "INITIATED")).toBe(false);
  });
});

describe("terminal states", () => {
  it("REJECTED / COLLECTED / EXPIRED are terminal", () => {
    expect(isTerminalClaim("REJECTED")).toBe(true);
    expect(isTerminalClaim("COLLECTED")).toBe(true);
    expect(isTerminalClaim("EXPIRED")).toBe(true);
    expect(allowedClaimTransitions("COLLECTED")).toEqual([]);
  });
  it("open states are not terminal", () => {
    expect(isTerminalClaim("INITIATED")).toBe(false);
  });
});

describe("actions", () => {
  it("maps each staff action to its target status", () => {
    expect(CLAIM_ACTIONS).toEqual({
      verify: "VERIFIED",
      approve: "APPROVED",
      reject: "REJECTED",
      collect: "COLLECTED",
    });
    expect(isClaimAction("verify")).toBe(true);
    expect(isClaimAction("expire")).toBe(false); // system-driven, not a staff action
  });
});

describe("item-status coupling", () => {
  it("reserves on INITIATED, returns on COLLECTED, releases on reject/expire", () => {
    expect(itemStatusForClaim("INITIATED")).toBe("PENDING_CLAIM");
    expect(itemStatusForClaim("COLLECTED")).toBe("RETURNED");
    expect(itemStatusForClaim("REJECTED")).toBe("AVAILABLE");
    expect(itemStatusForClaim("EXPIRED")).toBe("AVAILABLE");
  });
  it("leaves the item unchanged mid-process (VERIFIED / APPROVED)", () => {
    expect(itemStatusForClaim("VERIFIED")).toBeNull();
    expect(itemStatusForClaim("APPROVED")).toBeNull();
  });
});

describe("guards", () => {
  it("isClaimStatus accepts declared statuses only", () => {
    for (const s of CLAIM_STATUSES) expect(isClaimStatus(s)).toBe(true);
    expect(isClaimStatus("PENDING")).toBe(false);
  });
});
