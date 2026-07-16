import type { ItemStatusValue } from "@/lib/item-status";

/**
 * Claim status state machine (SPEC §5.1 `ClaimStatus`, §8.2; issue #11).
 *
 * ISOMORPHIC (no `server-only` import) so the SAME transition rules gate the
 * server-side DAL AND drive the staff UI (which only offers legal next actions).
 * The DAL is the security boundary; the UI mirrors these rules for good UX.
 *
 * Lifecycle:
 *   INITIATED → VERIFIED → APPROVED → COLLECTED         (happy path)
 *   INITIATED | VERIFIED | APPROVED → REJECTED          (staff rejects)
 *   INITIATED | VERIFIED | APPROVED → EXPIRED           (deadline passes)
 *   REJECTED | COLLECTED | EXPIRED  → ∅                 (terminal)
 */

export const CLAIM_STATUSES = [
  "INITIATED",
  "VERIFIED",
  "APPROVED",
  "REJECTED",
  "COLLECTED",
  "EXPIRED",
] as const;

export type ClaimStatusValue = (typeof CLAIM_STATUSES)[number];

const TRANSITIONS: Record<ClaimStatusValue, readonly ClaimStatusValue[]> = {
  INITIATED: ["VERIFIED", "REJECTED", "EXPIRED"],
  VERIFIED: ["APPROVED", "REJECTED", "EXPIRED"],
  APPROVED: ["COLLECTED", "REJECTED", "EXPIRED"],
  REJECTED: [],
  COLLECTED: [],
  EXPIRED: [],
};

export function isClaimStatus(value: unknown): value is ClaimStatusValue {
  return (
    typeof value === "string" &&
    (CLAIM_STATUSES as readonly string[]).includes(value)
  );
}

/** True iff `from → to` is a legal, non-idempotent transition. */
export function canTransitionClaim(
  from: ClaimStatusValue,
  to: ClaimStatusValue,
): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Legal next statuses (for building the staff action controls). */
export function allowedClaimTransitions(
  from: ClaimStatusValue,
): readonly ClaimStatusValue[] {
  return TRANSITIONS[from];
}

export function isTerminalClaim(status: ClaimStatusValue): boolean {
  return TRANSITIONS[status].length === 0;
}

/**
 * The staff-facing actions and the status each moves a claim TO. `expire` is
 * system-driven (deadline sweep), not a manual staff action.
 */
export const CLAIM_ACTIONS = {
  verify: "VERIFIED",
  approve: "APPROVED",
  reject: "REJECTED",
  collect: "COLLECTED",
} as const satisfies Record<string, ClaimStatusValue>;

export type ClaimAction = keyof typeof CLAIM_ACTIONS;

export function isClaimAction(value: unknown): value is ClaimAction {
  return typeof value === "string" && value in CLAIM_ACTIONS;
}

/**
 * The item status that a given claim status implies (SPEC §8.2 transactional
 * coupling). `null` means "leave the item status unchanged".
 *   - INITIATED → item PENDING_CLAIM (reserve it)
 *   - COLLECTED → item RETURNED      (handed back to its owner)
 *   - REJECTED | EXPIRED → item AVAILABLE (release the reservation)
 *   - VERIFIED | APPROVED → unchanged (still reserved, mid-process)
 */
export function itemStatusForClaim(
  status: ClaimStatusValue,
): ItemStatusValue | null {
  switch (status) {
    case "INITIATED":
      return "PENDING_CLAIM";
    case "COLLECTED":
      return "RETURNED";
    case "REJECTED":
    case "EXPIRED":
      return "AVAILABLE";
    default:
      return null;
  }
}

export const CLAIM_STATUS_LABELS: Record<ClaimStatusValue, string> = {
  INITIATED: "Initiated",
  VERIFIED: "Verified",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  COLLECTED: "Collected",
  EXPIRED: "Expired",
};
