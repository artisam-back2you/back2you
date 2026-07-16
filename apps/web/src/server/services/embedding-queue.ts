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
 * Contract (unchanged since #8):
 *   - Input: the `ItemPhoto.id` just created (tenant-scoped by the caller).
 *   - MUST NOT throw for the caller's happy path — a failed embedding must never
 *     abort item/photo creation (AGENT.md §8: the photo keeps `embeddedAt = null`
 *     and is retried by the backfill job). Errors are swallowed here AND the DAL
 *     wraps the call defensively.
 *   - Returns whether a vector was written so callers/metrics can observe it.
 */

export interface EnqueueEmbeddingResult {
  /** Whether a real embedding vector was written for the photo. */
  enqueued: boolean;
}

/**
 * Embed a freshly-attached item photo (inline for the MVP). Never throws.
 */
export async function enqueueEmbedding(
  itemPhotoId: string,
): Promise<EnqueueEmbeddingResult> {
  try {
    const result = await embedAndStorePhoto(itemPhotoId);
    return { enqueued: result.status === "embedded" };
  } catch {
    // Belt-and-braces: embedAndStorePhoto already returns (not throws) on
    // failure, but the seam's contract is that it can NEVER throw.
    return { enqueued: false };
  }
}
