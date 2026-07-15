/**
 * Upload policy constants + request schema (AGENT.md §4 "File uploads").
 *
 * This module is ISOMORPHIC (no `server-only` import) so the same allow-list and
 * limits drive the client-side picker, the presign route's Zod validation, and
 * the server-side magic-byte verifier — one source of truth, no drift.
 *
 * The policy is deliberately narrow: only three raster image types, a hard 10 MB
 * cap. Anything else is rejected before a presigned URL is ever minted.
 */
import { z } from "zod";

/** Allowed upload content types → canonical file extension for the storage key. */
export const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES;

/** Hard ceiling on a single upload: 10 MB (AGENT.md §4). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Type guard: is `value` one of the three allowed image content types? */
export function isAllowedImageType(value: string): value is AllowedImageType {
  return Object.prototype.hasOwnProperty.call(ALLOWED_IMAGE_TYPES, value);
}

/** Canonical extension for an allowed content type (e.g. `image/jpeg` → `jpg`). */
export function extensionForType(type: AllowedImageType): string {
  return ALLOWED_IMAGE_TYPES[type];
}

/**
 * Presign request body. `.strict()` rejects unknown fields (AGENT.md §4). Note
 * there is deliberately NO `filename` / `key` field — the server always mints a
 * random key; a user-supplied filename is never trusted as a storage key.
 */
export const presignRequestSchema = z
  .object({
    contentType: z.enum(
      Object.keys(ALLOWED_IMAGE_TYPES) as [AllowedImageType, ...AllowedImageType[]],
    ),
    size: z
      .number()
      .int("size must be an integer number of bytes")
      .positive("size must be greater than zero")
      .max(MAX_UPLOAD_BYTES, `size must not exceed ${MAX_UPLOAD_BYTES} bytes`),
  })
  .strict();

export type PresignRequest = z.infer<typeof presignRequestSchema>;
