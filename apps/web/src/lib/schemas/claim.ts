import { z } from "zod";

import { CLAIM_ACTIONS } from "@/lib/claim-status";

/**
 * Claim input schemas (SPEC §10.4; issue #11). ISOMORPHIC (no server-only
 * imports) so the DAL, routes, and client forms share one contract. Mutation
 * bodies are `.strict()`.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

export const initiateClaimSchema = z
  .object({
    /** Masked item reference from a search match (`M-XXXXXXX`). */
    itemRef: z.string().trim().min(3).max(40),
    claimantName: z.string().trim().min(1, "Your name is required").max(120),
    claimantContact: z
      .string()
      .trim()
      .min(3, "An email or phone is required")
      .max(160),
    note: optionalText(500),
  })
  .strict();

export const processClaimSchema = z
  .object({
    action: z.enum(Object.keys(CLAIM_ACTIONS) as [string, ...string[]]),
    notes: optionalText(1000),
  })
  .strict();

export type InitiateClaimBody = z.infer<typeof initiateClaimSchema>;
export type ProcessClaimBody = z.infer<typeof processClaimSchema>;
