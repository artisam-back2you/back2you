import { z } from "zod";

/**
 * Lost-report input schema (SPEC §8.1; issue #46). Isomorphic (no server-only
 * imports) so the DAL, the `POST /api/report-lost` route, and the public form
 * share ONE contract (AGENT.md §4).
 *
 * This is a PUBLIC, anonymous surface (like search/claims) — a visitor registers
 * a lost item to be notified when a matching found item is logged. Contact is
 * optional; without it we can persist the report but can't proactively notify.
 */
export const createLostReportSchema = z
  .object({
    category: z.string().trim().min(1, "Category is required").max(60),
    description: z.string().trim().min(3, "Describe the item").max(2000),
    /** Email or phone — how we reach the reporter on a match. Optional. */
    contact: z.string().trim().min(3).max(160).optional(),
    /** Opt in to proactive match notifications (default on when a contact is given). */
    notifyOptIn: z.boolean().optional(),
  })
  .strict();

export type CreateLostReportInput = z.infer<typeof createLostReportSchema>;

/** The confirmation returned to the reporter — never PII of anyone else. */
export interface LostReportConfirmation {
  id: string;
  referenceCode: string;
  status: "OPEN" | "MATCHED" | "CLOSED";
  notifyEnabled: boolean;
}
