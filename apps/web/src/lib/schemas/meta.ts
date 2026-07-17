import { z } from "zod";

/**
 * Per-tenant Meta (Messenger/WhatsApp) config input (issue #14; SPEC §10.7).
 * Isomorphic — shared by the `/api/settings/meta` route, the DAL, and the
 * settings form. `.strict()` so no stray keys smuggle into `settings` JSON.
 *
 * Tokens are supplied in PLAINTEXT here and encrypted at the DAL boundary before
 * they ever touch storage (AGENT.md §6). `null` clears a field; omission leaves
 * it unchanged. A getter NEVER echoes a token back — only booleans + routing ids.
 */

const routingId = z
  .string()
  .trim()
  .regex(/^[0-9]{1,32}$/, "Expected a numeric Meta id")
  .nullable()
  .optional();

const secret = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

export const updateMetaConfigSchema = z
  .object({
    /** Messenger Page ID (webhook `entry[].id`) — routes an inbound event to this tenant. */
    pageId: routingId,
    /** WhatsApp `phone_number_id` — routes an inbound WA event to this tenant. */
    phoneNumberId: routingId,
    /** Messenger Page access token (encrypted at rest). */
    pageToken: secret(500),
    /** WhatsApp access token (encrypted at rest). */
    waToken: secret(500),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export type UpdateMetaConfigInput = z.infer<typeof updateMetaConfigSchema>;
