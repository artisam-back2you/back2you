import { z } from "zod";

import { ITEM_STATUSES } from "@/lib/item-status";
import { ALLOWED_IMAGE_TYPES, type AllowedImageType } from "@/lib/uploads";

/**
 * Item + photo input schemas (SPEC §5.2, §10.2; issue #8). ISOMORPHIC (no
 * server-only imports) so the DAL, the route handlers, AND the client forms share
 * one source of truth (AGENT.md §4 "validate at every boundary"). Sensitive
 * mutation bodies are `.strict()` — unknown fields are rejected.
 */

/** Trim + collapse blank optionals to `undefined` (a blank field is not a value). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

export const itemStatusSchema = z.enum([...ITEM_STATUSES]);

/**
 * `foundAt`: accept an ISO string or Date; must be a real, non-future instant
 * (a small skew tolerance covers client/server clock drift).
 */
const foundAtSchema = z.coerce
  .date()
  .refine((d) => !Number.isNaN(d.getTime()), "Invalid date")
  .refine((d) => d.getTime() <= Date.now() + 60_000, "Found date can't be in the future");

/** Free-form, tenant-safe metadata bag. Kept small; never a place for secrets. */
const metadataSchema = z.record(z.string(), z.unknown());

export const createItemSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(160),
    description: optionalText(2000),
    category: z.string().trim().min(1, "Category is required").max(80),
    locationId: z.string().trim().min(1).max(60).optional(),
    foundAt: foundAtSchema,
    /** Free-text notes — persisted into `metadata.notes` (Item has no notes column). */
    notes: optionalText(2000),
    metadata: metadataSchema.optional(),
  })
  .strict();

export const updateItemSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: optionalText(2000),
    category: z.string().trim().min(1).max(80).optional(),
    status: itemStatusSchema.optional(),
    // `null` clears the location; omitted leaves it unchanged.
    locationId: z.string().trim().min(1).max(60).nullable().optional(),
    notes: optionalText(2000),
  })
  .strict();

/**
 * Inventory list query (SPEC §10.2: category, status, date, location, q +
 * pagination). Query-string values arrive as strings, so numbers/dates are
 * `z.coerce`d. `.strict()` rejects stray params.
 */
export const listItemsQuerySchema = z
  .object({
    status: itemStatusSchema.optional(),
    category: optionalText(80),
    q: optionalText(160),
    locationId: optionalText(60),
    foundFrom: z.coerce.date().optional(),
    foundTo: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const allowedContentType = z.enum(
  Object.keys(ALLOWED_IMAGE_TYPES) as [AllowedImageType, ...AllowedImageType[]],
);

/**
 * Photo-attach body (SPEC §10.2 `POST /api/items/:id/photos`). The client sends
 * the `storageKey` it received from `/api/uploads/presign` after PUTting the
 * bytes; the server re-verifies the key belongs to the caller's tenant AND that
 * the stored object's magic bytes match before creating the row.
 */
export const attachPhotoSchema = z
  .object({
    storageKey: z.string().trim().min(1).max(512),
    contentType: allowedContentType,
    isPrimary: z.boolean().optional().default(false),
    width: z.number().int().positive().max(20000).optional(),
    height: z.number().int().positive().max(20000).optional(),
    blurhash: z.string().trim().max(120).optional(),
  })
  .strict();

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;
export type AttachPhotoInput = z.infer<typeof attachPhotoSchema>;
