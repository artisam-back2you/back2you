import "server-only";

/**
 * Embedding-enqueue SEAM (SPEC §6 "Indexing on photo upload", AGENT.md §12
 * "keep the seam"). Issue #8 defines the seam; issue #9 (matching) fills it.
 *
 * When a photo is attached to an item, the item-photos DAL calls
 * `enqueueEmbedding(itemPhotoId)`. TODAY this is a deliberate NO-OP: the photo
 * row is created with `embedding = null` / `embeddedAt = null`, so search simply
 * ignores it (SPEC §5.4 filters `embedding IS NOT NULL`). When #9 lands, it
 * replaces the body of this ONE function — computing the Voyage multimodal
 * vector (`input_type="document"`, 1024-dim) and writing it back — WITHOUT any
 * caller having to change: the call site, its signature, and its
 * best-effort/failure contract are already fixed here.
 *
 * Contract (stable for #9):
 *   - Input: the `ItemPhoto.id` just created (tenant-scoped by the caller).
 *   - MUST NOT throw for the caller's happy path — a failed/queued embedding must
 *     never abort item/photo creation (AGENT.md §8: mark `embeddedAt = null` and
 *     retry). The DAL additionally wraps the call defensively.
 *   - Returns whether the job was enqueued so callers/metrics can observe it.
 */

export interface EnqueueEmbeddingResult {
  /** Whether a real embedding job was enqueued. Always `false` in the #8 stub. */
  enqueued: boolean;
}

/**
 * Enqueue the multimodal embedding job for a freshly-attached item photo.
 *
 * NO-OP stub for issue #8 — leaves `embeddedAt = null`. Replaced by issue #9.
 */
export async function enqueueEmbedding(
  itemPhotoId: string,
): Promise<EnqueueEmbeddingResult> {
  // Intentionally does nothing yet (see module docstring). Referenced so the
  // parameter is part of the committed signature #9 must honour.
  void itemPhotoId;
  return { enqueued: false };
}
