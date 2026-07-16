import { z } from "zod";

/**
 * Tracker input schemas (SPEC §5.2 Tracker/TrackerBatch, §10.5; issue #12).
 * Isomorphic (no server-only imports) so the DAL, the route handlers, and the
 * client forms share one contract (AGENT.md §4).
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

/** Admin issues a batch of N codes. Bounded so one request can't mint millions. */
export const issueBatchSchema = z
  .object({
    quantity: z.number().int().min(1, "At least one").max(500, "At most 500 per batch"),
    note: optionalText(200),
  })
  .strict();

export type IssueBatchInput = z.infer<typeof issueBatchSchema>;

/** Owner registers a tracker; may attach a friendly label ("Blue backpack"). */
export const registerTrackerSchema = z
  .object({
    itemLabel: optionalText(120),
  })
  .strict();

export type RegisterTrackerInput = z.infer<typeof registerTrackerSchema>;

/** Staff links a found tracker to an inventory item. */
export const linkTrackerSchema = z
  .object({
    itemId: z.string().trim().min(1, "itemId is required").max(64),
  })
  .strict();

export type LinkTrackerInput = z.infer<typeof linkTrackerSchema>;
