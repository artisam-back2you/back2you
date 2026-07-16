import "server-only";

import { embedAndStorePhoto } from "@/server/dal/embeddings";

/**
 * Embedding-enqueue SEAM (SPEC §6 "Indexing on photo upload", AGENT.md §12).
 * Defined by #8; FILLED by #9 (matching).
 *
 * When a photo is attached to an item, the item-photos DAL calls
 * `enqueueEmbedding(itemPhotoId)`. For the MVP this embeds INLINE (SPEC §6:
 * "or does it inline for MVP") by delegating to `embedAndStorePhoto`, which
 * computes the Voyage `document` vector and writes it into `ItemPhoto.embedding`.
 * The queue abstraction is retained so a later change can swap the body for a
 * real BullMQ enqueue without touching the call site.
 *
 * LATENCY (review #9): this runs on the awaited `POST /api/items/:id/photos`
 * request path, so the inline Voyage call is TIME-BOXED — a single attempt with
 * a short timeout. A slow/down Voyage therefore delays attach by at most
 * `INLINE_EMBED_TIMEOUT_MS`, not the client's full `3 × 15s` retry budget; the
 * photo simply keeps `embeddedAt = null` and is re-embedded (with the generous
 * default retries) by `backfillPendingEmbeddings`. This keeps immediate indexing
 * for the healthy path without coupling attach latency to Voyage availability.
 *
 * Contract (unchanged since #8):
 *   - Input: the `ItemPhoto.id` just created (tenant-scoped by the caller).
 *   - MUST NOT throw for the caller's happy path — a failed embedding must never
 *     abort item/photo creation. Errors are swallowed here AND the DAL wraps the
 *     call defensively.
 *   - Returns whether a vector was written so callers/metrics can observe it.
 */

/** Single attempt, short timeout — the inline attach path must not hang. */
const INLINE_EMBED_TIMEOUT_MS = 8_000;

export interface EnqueueEmbeddingResult {
  /** Whether a real embedding vector was written for the photo. */
  enqueued: boolean;
}

/**
 * Embed a freshly-attached item photo (inline, time-boxed, for the MVP). Never
 * throws.
 */
export async function enqueueEmbedding(
  itemPhotoId: string,
): Promise<EnqueueEmbeddingResult> {
  try {
    const result = await embedAndStorePhoto(itemPhotoId, {
      voyageOptions: { maxAttempts: 1, timeoutMs: INLINE_EMBED_TIMEOUT_MS },
    });
    return { enqueued: result.status === "embedded" };
  } catch {
    // Belt-and-braces: embedAndStorePhoto already returns (not throws) on
    // failure, but the seam's contract is that it can NEVER throw.
    return { enqueued: false };
  }
}
