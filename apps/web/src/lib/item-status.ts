/**
 * Item status state machine (SPEC §5.1 `ItemStatus`, issue #8).
 *
 * ISOMORPHIC (no `server-only` import) so the SAME transition rules drive both
 * the server-side enforcement in the DAL AND the client UI (which offers only the
 * legal next statuses). The DAL is the security boundary — the UI merely mirrors
 * these rules for a good experience.
 *
 * Lifecycle:
 *   AVAILABLE ⇄ PENDING_CLAIM  (a claim is opened / rejected-or-expired)
 *   AVAILABLE | PENDING_CLAIM → RETURNED | DISPOSED | ARCHIVED
 *   RETURNED | DISPOSED       → ARCHIVED   (near-terminal: only archivable)
 *   ARCHIVED                  → ∅          (terminal)
 */

export const ITEM_STATUSES = [
  "AVAILABLE",
  "PENDING_CLAIM",
  "RETURNED",
  "DISPOSED",
  "ARCHIVED",
] as const;

export type ItemStatusValue = (typeof ITEM_STATUSES)[number];

/** For each status, the set of statuses it may legally transition TO (excludes self). */
const TRANSITIONS: Record<ItemStatusValue, readonly ItemStatusValue[]> = {
  AVAILABLE: ["PENDING_CLAIM", "RETURNED", "DISPOSED", "ARCHIVED"],
  PENDING_CLAIM: ["AVAILABLE", "RETURNED", "DISPOSED", "ARCHIVED"],
  RETURNED: ["ARCHIVED"],
  DISPOSED: ["ARCHIVED"],
  ARCHIVED: [],
};

export function isItemStatus(value: unknown): value is ItemStatusValue {
  return (
    typeof value === "string" &&
    (ITEM_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * True iff `from → to` is a legal transition. A no-op (`from === to`) is treated
 * as legal (idempotent PATCH), so only a genuine status CHANGE is machine-gated.
 */
export function canTransition(
  from: ItemStatusValue,
  to: ItemStatusValue,
): boolean {
  if (from === to) return true;
  return TRANSITIONS[from].includes(to);
}

/** The legal next statuses (excluding the current one) — for building UI controls. */
export function allowedTransitions(
  from: ItemStatusValue,
): readonly ItemStatusValue[] {
  return TRANSITIONS[from];
}

/** Human labels for the pill / dropdowns (BRAND §2 status table). */
export const ITEM_STATUS_LABELS: Record<ItemStatusValue, string> = {
  AVAILABLE: "Available",
  PENDING_CLAIM: "Pending Claim",
  RETURNED: "Returned",
  DISPOSED: "Disposed",
  ARCHIVED: "Archived",
};
