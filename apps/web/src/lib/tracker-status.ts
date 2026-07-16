/**
 * Tracker lifecycle + code format (SPEC §5.1, §7, §17.4; issue #12). Isomorphic
 * (no server-only imports) so the DAL enforces the machine and the UI mirrors it
 * from ONE source of truth — exactly like `claim-status.ts` for claims.
 *
 * A tracker is a QR sticker an owner pre-registers. Its states (SPEC §5.1
 * `TrackerStatus`):
 *   UNREGISTERED → ACTIVE      (owner scans + registers)
 *   ACTIVE       → REPORTED_LOST (owner reports it lost)
 *   REPORTED_LOST → ACTIVE      (owner cancels / found it themselves)
 *   ACTIVE|REPORTED_LOST → RECOVERED (the linked found item was collected)
 *   RECOVERED    → REPORTED_LOST (lost again in a later cycle)
 *   any(non-DISABLED) → DISABLED (admin retires the code)
 * DISABLED is terminal.
 */

export type TrackerStatusValue =
  | "UNREGISTERED"
  | "ACTIVE"
  | "REPORTED_LOST"
  | "RECOVERED"
  | "DISABLED";

/** The owner/staff/system actions that drive the machine → their target state. */
export const TRACKER_ACTIONS = {
  register: "ACTIVE",
  reportLost: "REPORTED_LOST",
  markFound: "ACTIVE",
  recover: "RECOVERED",
  disable: "DISABLED",
} as const;

export type TrackerAction = keyof typeof TRACKER_ACTIONS;

/** Legal transitions per current state (SPEC §5.1). A missing edge is illegal. */
const ALLOWED: Record<TrackerStatusValue, readonly TrackerStatusValue[]> = {
  UNREGISTERED: ["ACTIVE", "DISABLED"],
  ACTIVE: ["REPORTED_LOST", "RECOVERED", "DISABLED"],
  REPORTED_LOST: ["ACTIVE", "RECOVERED", "DISABLED"],
  RECOVERED: ["REPORTED_LOST", "DISABLED"],
  DISABLED: [], // terminal
};

/** True iff `to` is a legal next state from `from` (same-state is a no-op = false). */
export function canTransitionTracker(
  from: TrackerStatusValue,
  to: TrackerStatusValue,
): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}

/**
 * The states each ACTION may legally start from. Kept explicit (not derived from
 * the target) because two actions can share a target — `register` and `markFound`
 * both land on ACTIVE, but only `register` is legal from UNREGISTERED. Every
 * (source → `TRACKER_ACTIONS[action]`) pair here is a legal `ALLOWED` edge.
 */
const ACTION_SOURCES: Record<TrackerAction, readonly TrackerStatusValue[]> = {
  register: ["UNREGISTERED"],
  reportLost: ["ACTIVE", "RECOVERED"],
  markFound: ["REPORTED_LOST"],
  recover: ["ACTIVE", "REPORTED_LOST"],
  disable: ["UNREGISTERED", "ACTIVE", "REPORTED_LOST", "RECOVERED"],
};

/** Which states a given action may legally start from. */
export function actionLegalFrom(action: TrackerAction): TrackerStatusValue[] {
  return [...ACTION_SOURCES[action]];
}

/** True iff `action` may be applied to a tracker currently in `from`. */
export function canApplyAction(action: TrackerAction, from: TrackerStatusValue): boolean {
  return ACTION_SOURCES[action].includes(from);
}

// ── code format ──────────────────────────────────────────────────────────────

/**
 * Crockford base32 minus ambiguous glyphs (no I/L/O/U) — human-legible on a
 * printed sticker and unambiguous when typed. 32^6 ≈ 1.07e9 codes; issuance
 * collision-checks, so the effective space is plenty for `B2Y-XXXX-XX`.
 */
export const TRACKER_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const TRACKER_CODE_RE = /^B2Y-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{2}$/;

/** Format 6 alphabet chars as `B2Y-XXXX-XX`. */
export function formatTrackerCode(body: string): string {
  const b = body.toUpperCase();
  return `B2Y-${b.slice(0, 4)}-${b.slice(4, 6)}`;
}

/** True iff `code` is a canonical tracker code (uppercase, correct alphabet). */
export function isTrackerCode(code: string): boolean {
  return TRACKER_CODE_RE.test(code);
}

/** Normalize user/URL input to the canonical uppercase code (or null if invalid). */
export function normalizeTrackerCode(input: string): string | null {
  const c = input.trim().toUpperCase();
  return isTrackerCode(c) ? c : null;
}
