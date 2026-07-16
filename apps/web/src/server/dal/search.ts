import "server-only";

import { toSql } from "pgvector";

import { prisma as realPrisma } from "@/server/db";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  bucketForSimilarity,
  distanceToSimilarity,
  maskReference,
  resolveMatchConfig,
  type MaskedMatch,
  type MatchConfig,
} from "@/lib/search";
import { embedImage, embedText, isVoyageConfigured } from "@/server/services/voyage";

/**
 * Search DAL (SPEC §6, §10.3; AGENT.md §7, §8; issue #9).
 *
 * PUBLIC, tenant-scoped read surface for Default users. Search has no session
 * (the public hub is anonymous), so — unlike the staff DAL — it takes an explicit
 * `tenantId` (resolved from the request host/slug) and every query is pinned to
 * it. It returns ONLY the masked projection (SPEC §6 privacy rule): the item
 * name, exact location, and photos NEVER leave the server. The masking is
 * computed HERE, server-side; the #10 UI merely renders it.
 *
 * Ranking:
 *   - Image → pgvector cosine KNN over `AVAILABLE`, embedding-bearing photos,
 *     aggregated per item (`MIN(distance)`, SPEC §5.4).
 *   - Text  → HYBRID max-fusion of the same semantic KNN (query embedding) and a
 *     Postgres full-text search over name/description/category. Text search still
 *     works when Voyage is unconfigured (semantic half degrades to empty).
 * Similarity is threshold-gated per tenant; below the floor → "no confident
 * match" rather than a forced bad result.
 */

const KNN_CANDIDATES = 48; // over-fetch, then gate + trim to config.maxResults

export interface SearchDeps {
  prisma?: PrismaClient;
  embedImage?: typeof embedImage;
  embedText?: typeof embedText;
  voyageConfigured?: () => boolean;
}

export interface ImageSearchInput {
  tenantId: string;
  bytes: Uint8Array;
  contentType: string;
  userId?: string | null;
  channel?: "WEB" | "MOBILE" | "MESSENGER" | "WHATSAPP";
}

export interface TextSearchInput {
  tenantId: string;
  text: string;
  userId?: string | null;
  channel?: "WEB" | "MOBILE" | "MESSENGER" | "WHATSAPP";
}

export interface SearchResult {
  matches: MaskedMatch[];
  /** True when the query could not be embedded (e.g. Voyage unconfigured). */
  degraded: boolean;
}

/** Image search: embed the query image → KNN → gate → mask. */
export async function searchByImage(
  input: ImageSearchInput,
  deps: SearchDeps = {},
): Promise<SearchResult> {
  const db = deps.prisma ?? realPrisma;
  const embed = deps.embedImage ?? embedImage;
  const configured = (deps.voyageConfigured ?? (() => isVoyageConfigured()))();

  const config = await loadMatchConfig(db, input.tenantId);

  let semantic: ScoredId[] = [];
  let degraded = false;
  if (configured) {
    try {
      const vector = await embed(input.bytes, input.contentType, "query");
      semantic = await knnCandidates(db, input.tenantId, vector);
    } catch {
      degraded = true; // embedding failed — return no matches, not an error
    }
  } else {
    degraded = true;
  }

  const matches = await assembleMatches(db, input.tenantId, semantic, config);
  await logSearch(db, {
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    channel: input.channel ?? "WEB",
    type: "IMAGE",
    queryText: null,
    matches,
  });
  return { matches, degraded };
}

/** Text search: hybrid semantic KNN + full-text, max-fused → gate → mask. */
export async function searchByText(
  input: TextSearchInput,
  deps: SearchDeps = {},
): Promise<SearchResult> {
  const db = deps.prisma ?? realPrisma;
  const embed = deps.embedText ?? embedText;
  const configured = (deps.voyageConfigured ?? (() => isVoyageConfigured()))();

  const config = await loadMatchConfig(db, input.tenantId);

  // Semantic half (best-effort — text search survives a Voyage outage).
  let semantic: ScoredId[] = [];
  let degraded = false;
  if (configured) {
    try {
      const vector = await embed(input.text, "query");
      semantic = await knnCandidates(db, input.tenantId, vector);
    } catch {
      degraded = true;
    }
  } else {
    degraded = true;
  }

  // Lexical half (full-text), normalized to 0..1 by the top rank in the set.
  const lexical = await ftsCandidates(db, input.tenantId, input.text);
  const maxRank = lexical.reduce((m, r) => Math.max(m, r.score), 0);
  const lexNorm: ScoredId[] =
    maxRank > 0
      ? lexical.map((r) => ({ id: r.id, score: r.score / maxRank }))
      : [];

  // Max-fusion: the strongest signal (semantic OR lexical) wins per item.
  const fused = fuseByMax(semantic, lexNorm);

  const matches = await assembleMatches(db, input.tenantId, fused, config);
  await logSearch(db, {
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    channel: input.channel ?? "WEB",
    type: "TEXT",
    queryText: input.text,
    matches,
  });
  return { matches, degraded };
}

// ── internals ───────────────────────────────────────────────────────────────

interface ScoredId {
  id: string;
  /** A similarity-like score in (roughly) −1..1; higher is better. */
  score: number;
}

async function loadMatchConfig(
  db: PrismaClient,
  tenantId: string,
): Promise<MatchConfig> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true },
  });
  return resolveMatchConfig(tenant?.settings);
}

/** Per-item cosine KNN (SPEC §5.4): MIN distance over embedding-bearing photos. */
async function knnCandidates(
  db: PrismaClient,
  tenantId: string,
  vector: number[],
): Promise<ScoredId[]> {
  const rows = await db.$queryRaw<Array<{ id: string; distance: number }>>`
    SELECT i.id AS id, MIN(p.embedding <=> ${toSql(vector)}::vector) AS distance
    FROM "ItemPhoto" p
    JOIN "Item" i ON i.id = p."itemId"
    WHERE i."tenantId" = ${tenantId}
      AND i.status = 'AVAILABLE'
      AND p.embedding IS NOT NULL
    GROUP BY i.id
    ORDER BY distance ASC
    LIMIT ${KNN_CANDIDATES}`;
  return rows.map((r) => ({
    id: r.id,
    score: distanceToSimilarity(Number(r.distance)),
  }));
}

/** Postgres full-text search over name/description/category (no extension). */
async function ftsCandidates(
  db: PrismaClient,
  tenantId: string,
  text: string,
): Promise<ScoredId[]> {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const rows = await db.$queryRaw<Array<{ id: string; rank: number }>>`
    SELECT i.id AS id,
      ts_rank(
        to_tsvector('simple',
          coalesce(i.name,'') || ' ' || coalesce(i.description,'') || ' ' || coalesce(i.category,'')),
        plainto_tsquery('simple', ${trimmed})
      ) AS rank
    FROM "Item" i
    WHERE i."tenantId" = ${tenantId}
      AND i.status = 'AVAILABLE'
      AND to_tsvector('simple',
            coalesce(i.name,'') || ' ' || coalesce(i.description,'') || ' ' || coalesce(i.category,''))
          @@ plainto_tsquery('simple', ${trimmed})
    ORDER BY rank DESC
    LIMIT ${KNN_CANDIDATES}`;
  return rows.map((r) => ({ id: r.id, score: Number(r.rank) }));
}

/** Merge two scored lists keeping, per id, the higher score (max-fusion). */
function fuseByMax(a: ScoredId[], b: ScoredId[]): ScoredId[] {
  const best = new Map<string, number>();
  for (const { id, score } of [...a, ...b]) {
    const prev = best.get(id);
    if (prev === undefined || score > prev) best.set(id, score);
  }
  return [...best.entries()].map(([id, score]) => ({ id, score }));
}

/**
 * Gate scored candidates by the tenant threshold, load the maskable metadata for
 * the survivors (tenant-pinned), and project to masked matches sorted by score.
 */
async function assembleMatches(
  db: PrismaClient,
  tenantId: string,
  scored: ScoredId[],
  config: MatchConfig,
): Promise<MaskedMatch[]> {
  // Gate first so we only load metadata for items we will actually return.
  const gated = scored
    .map((s) => ({ ...s, bucket: bucketForSimilarity(s.score, config) }))
    .filter((s) => s.bucket !== null)
    .sort((x, y) => y.score - x.score)
    .slice(0, config.maxResults);

  if (gated.length === 0) return [];

  const items = await db.item.findMany({
    where: {
      id: { in: gated.map((g) => g.id) },
      tenantId,
      status: "AVAILABLE",
    },
    select: {
      id: true,
      category: true,
      foundAt: true,
      location: { select: { name: true, building: true } },
    },
  });
  const byId = new Map(items.map((i) => [i.id, i]));

  const matches: MaskedMatch[] = [];
  for (const g of gated) {
    const item = byId.get(g.id);
    if (!item) continue; // status changed between KNN and load — drop it
    matches.push({
      ref: maskReference(item.id),
      confidence: g.bucket!,
      similarity: Math.round(Math.min(Math.max(g.score, 0), 1) * 100) / 100,
      category: item.category,
      area: item.location?.name ?? item.location?.building ?? null,
      foundAt: item.foundAt.toISOString().slice(0, 10),
    });
  }
  return matches;
}

/** Record a search for auditing/telemetry — masked refs only, never raw PII. */
async function logSearch(
  db: PrismaClient,
  entry: {
    tenantId: string;
    userId: string | null;
    channel: "WEB" | "MOBILE" | "MESSENGER" | "WHATSAPP";
    type: "TEXT" | "IMAGE";
    queryText: string | null;
    matches: MaskedMatch[];
  },
): Promise<void> {
  try {
    await db.searchLog.create({
      data: {
        tenantId: entry.tenantId,
        userId: entry.userId,
        channel: entry.channel,
        type: entry.type,
        queryText: entry.queryText,
        queryImageKey: null, // query images are not retained (AGENT.md §7)
        topResults: entry.matches.map((m) => ({
          ref: m.ref,
          similarity: m.similarity,
          confidence: m.confidence,
        })),
      },
    });
  } catch {
    // Telemetry must never break a search response.
  }
}
