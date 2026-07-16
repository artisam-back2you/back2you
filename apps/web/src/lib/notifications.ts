/**
 * Notification contract (SPEC §5.2, §7, §11; issue #13). ISOMORPHIC — the payload
 * SHAPES + the display rendering are shared by the dispatcher (server) and the
 * in-app bell (client). Payloads are deliberately MINIMAL and carry NO PII or
 * photos (AGENT.md §7): only safe references (a masked reference code, a
 * category, a status). The renderers below can therefore never leak — they only
 * ever read these safe fields.
 */

export const NOTIFICATION_TYPES = {
  /** To STAFF: a new claim was initiated on an item. */
  NEW_CLAIM: "claim.new",
  /** To the CLAIMANT: their claim's status changed. */
  CLAIM_STATUS: "claim.status",
  /** To a tracker OWNER: their tracker was linked to a found item (#12 seam). */
  TRACKER_LINKED: "tracker.linked",
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

/** PII-safe payloads. No names, contacts, exact locations, or photos — ever. */
export interface NewClaimPayload {
  referenceCode: string;
  itemCategory: string;
}
export interface ClaimStatusPayload {
  referenceCode: string;
  itemCategory: string;
  status: string;
}
export interface TrackerLinkedPayload {
  trackerCode: string;
  itemCategory: string;
}

export type NotificationPayload =
  | NewClaimPayload
  | ClaimStatusPayload
  | TrackerLinkedPayload;

export interface NotificationView {
  id: string;
  type: string;
  channel: string;
  readAt: string | null;
  createdAt: string;
  title: string;
  body: string;
  icon: string;
  /** In-app deep link (staff routes) — absent for recipient-only notifications. */
  href: string | null;
}

const CLAIM_STATUS_COPY: Record<string, string> = {
  INITIATED: "has been received",
  VERIFIED: "has been verified",
  APPROVED: "has been approved — you can collect it during office hours",
  REJECTED: "was not approved",
  COLLECTED: "is complete — thanks!",
  EXPIRED: "has expired",
};

/**
 * Render a notification for display from its (safe) type + payload. Pure and
 * total: unknown types fall back to a generic line rather than throwing.
 */
export function describeNotification(
  type: string,
  payload: Record<string, unknown>,
): { title: string; body: string; icon: string; href: string | null } {
  const ref = typeof payload.referenceCode === "string" ? payload.referenceCode : "";
  const category = typeof payload.itemCategory === "string" ? payload.itemCategory : "an item";
  const status = typeof payload.status === "string" ? payload.status : "";

  switch (type) {
    case NOTIFICATION_TYPES.NEW_CLAIM:
      return {
        title: "New claim",
        body: `Someone claimed a ${category} (${ref}). Review it in the Claim Center.`,
        icon: "assignment_ind",
        href: "/claims",
      };
    case NOTIFICATION_TYPES.CLAIM_STATUS:
      return {
        title: "Claim update",
        body: `Your claim on a ${category} (${ref}) ${CLAIM_STATUS_COPY[status] ?? "was updated"}.`,
        icon: "fact_check",
        href: null,
      };
    case NOTIFICATION_TYPES.TRACKER_LINKED:
      return {
        title: "Your tracker was found",
        body: `A tracker you own was matched to a found ${category}.`,
        icon: "qr_code_2",
        href: null,
      };
    default:
      return { title: "Notification", body: "You have a new notification.", icon: "notifications", href: null };
  }
}

/** Subject/body for the EMAIL channel — same safe copy, no PII. */
export function emailContent(
  type: string,
  payload: Record<string, unknown>,
): { subject: string; text: string } {
  const d = describeNotification(type, payload);
  return { subject: `${d.title} · Back2You`, text: d.body };
}

export const IN_APP = "IN_APP";
export const EXTERNAL_CHANNELS = ["PUSH", "EMAIL", "MESSENGER", "WHATSAPP"] as const;
export type ExternalChannel = (typeof EXTERNAL_CHANNELS)[number];

export function isExternalChannel(channel: string): boolean {
  return (EXTERNAL_CHANNELS as readonly string[]).includes(channel);
}
