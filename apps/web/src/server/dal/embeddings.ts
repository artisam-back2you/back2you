import "server-only";

import { toSql } from "pgvector";

import { env } from "@/lib/env";
import { prisma as realPrisma } from "@/server/db";
import type { PrismaClient } from "@/generated/prisma/client";
import { getObjectBytes } from "@/server/services/storage";
import {
  VoyageNotConfiguredError,
  embedImage,
  isVoyageConfigured,
  type VoyageDeps,
} from "@/server/services/voyage";

/**
 * Photo embedding pipeline (SPEC §6 indexing, AGENT.md §8; issue #9).
 *
 * This is the ONLY place a Voyage `document` vector is written into
 * `ItemPhoto.embedding`. It is a system/background concern (keyed by photo id,
 * not a tenant session) so — like `admin.ts` — it uses the Prisma client
 * directly; every write is still pinned to the photo's own `tenantId`.
 *
 * The vector column is `Unsupported("vector(1024)")`, so reads/writes of it go
 * through raw SQL (`toSql()` from the `pgvector` package serializes the array).
 *
 * Failure policy (AGENT.md §8): an embedding failure is NON-fatal — the photo
 * keeps `embeddedAt = null` and is simply re-tried by the backfill job. It must
 * never surface as an error to item/photo creation.
 */

/** Injectable dependencies (test seam). */
export interface EmbeddingDeps {
  prisma?: Pick<PrismaClient, "itemPhoto" | "$executeRaw">;
  getBytes?: typeof getObjectBytes;
  embed?: typeof embedImage;
  voyageConfigured?: () => boolean;
  /**
   * Bounds for the Voyage call (attempts/timeout). The inline attach path passes
   * tight bounds so a slow/down Voyage can't hang the request; the durable
   * backfill job uses the generous defaults for real retries.
   */
  voyageOptions?: Pick<VoyageDeps, "maxAttempts" | "timeoutMs">;
}

export type EmbedPhotoResult =
  | { status: "embedded"; model: string }
  | { status: "skipped"; reason: "not_configured" }
  | { status: "failed"; reason: string }
  | { status: "not_found" };

/**
 * Embed ONE item photo (indexing) and store its vector. Best-effort: returns a
 * result object rather than throwing so the attach path / backfill loop can keep
 * going. A `document` input_type is used (queries use `query` — SPEC §6, §8).
 */
export async function embedAndStorePhoto(
  photoId: string,
  deps: EmbeddingDeps = {},
): Promise<EmbedPhotoResult> {
  const db = deps.prisma ?? realPrisma;
  const getBytes = deps.getBytes ?? getObjectBytes;
  const embed = deps.embed ?? embedImage;
  const configured = deps.voyageConfigured ?? (() => isVoyageConfigured());

  // No key → deliberately skip (leave embeddedAt null); the row stays retryable.
  if (!configured()) return { status: "skipped", reason: "not_configured" };

  const photo = await db.itemPhoto.findUnique({
    where: { id: photoId },
    select: { id: true, storageKey: true, contentType: true, tenantId: true },
  });
  if (!photo) return { status: "not_found" };

  try {
    const bytes = await getBytes(photo.storageKey);
    const vector = await embed(
      bytes,
      photo.contentType,
      "document",
      deps.voyageOptions,
    );
    const model = env.VOYAGE_EMBED_MODEL;

    // Raw write: the vector column is Prisma-`Unsupported`. Pinned to the
    // photo's own tenant (defense-in-depth — never a cross-tenant write).
    await db.$executeRaw`
      UPDATE "ItemPhoto"
      SET embedding = ${toSql(vector)}::vector,
          "embeddingModel" = ${model},
          "embeddedAt" = now()
      WHERE id = ${photo.id} AND "tenantId" = ${photo.tenantId}`;

    return { status: "embedded", model };
  } catch (err) {
    if (err instanceof VoyageNotConfiguredError) {
      return { status: "skipped", reason: "not_configured" };
    }
    return {
      status: "failed",
      reason: err instanceof Error ? err.message : "unknown error",
    };
  }
}

export interface BackfillResult {
  scanned: number;
  embedded: number;
  failed: number;
  skipped: number;
}

/**
 * Backfill embeddings for photos that don't have one yet (`embeddedAt IS NULL`),
 * or — when `staleModel` is set — for photos embedded with a DIFFERENT model
 * (a model/dim change requires a full re-embed; never mix dims in one index,
 * AGENT.md §8). Processes at most `limit` photos per call (safe to run on a
 * schedule). Sequential to respect Voyage rate/size limits.
 */
export async function backfillPendingEmbeddings(
  opts: { limit?: number; staleModel?: boolean } = {},
  deps: EmbeddingDeps = {},
): Promise<BackfillResult> {
  const db = deps.prisma ?? realPrisma;
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);

  const where = opts.staleModel
    ? {
        OR: [
          { embeddedAt: null },
          { embeddingModel: { not: env.VOYAGE_EMBED_MODEL } },
        ],
      }
    : { embeddedAt: null };

  const pending = await db.itemPhoto.findMany({
    where,
    select: { id: true },
    take: limit,
    orderBy: { createdAt: "asc" },
  });

  const result: BackfillResult = {
    scanned: pending.length,
    embedded: 0,
    failed: 0,
    skipped: 0,
  };

  for (const { id } of pending) {
    const r = await embedAndStorePhoto(id, deps);
    if (r.status === "embedded") result.embedded += 1;
    else if (r.status === "failed") result.failed += 1;
    else result.skipped += 1;
  }

  return result;
}
