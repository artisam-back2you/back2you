/**
 * Search + masking contract (SPEC §6 privacy rule, AGENT.md §7; issue #9).
 *
 * ISOMORPHIC (no server-only deps): the masked-match SHAPE and the confidence
 * bucketing live here so the search DAL (which computes them server-side) and
 * the public Search UI (#10, which only renders them) share one definition.
 *
 * The privacy invariant: a Default user's search result contains ONLY a
 * confidence bucket, category, approximate area, date found, and a MASKED
 * reference — never the item name, exact location, contact, or full image.
 * Enforcement is server-side; blur is UI reinforcement only.
 */

export type ConfidenceBucket = "likely" | "possible";

/** The only fields a Default user ever receives for a match (SPEC §6). */
export interface MaskedMatch {
  /** A stable, non-reversible short reference (never the raw item id). */
  ref: string;
  confidence: ConfidenceBucket;
  /** 0..1 similarity, rounded — for ordering/telemetry, safe to expose. */
  similarity: number;
  category: string;
  /** Approximate area (location name/building), never an exact room. */
  area: string | null;
  /** ISO date (day precision) the item was found. */
  foundAt: string;
}

/** Per-tenant tunable matching knobs (SPEC §6 "Tuning knobs"). */
export interface MatchConfig {
  /** Minimum similarity to surface at all; below → "no confident match". */
  minSimilarity: number;
  /** Similarity at/above which a match is bucketed "likely" (else "possible"). */
  likelySimilarity: number;
  /** Max matches returned. */
  maxResults: number;
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  minSimilarity: 0.45,
  likelySimilarity: 0.6,
  maxResults: 12,
};

const MAX_RESULTS_CAP = 24;

/**
 * Resolve the effective match config from a tenant's `settings` JSON, clamped to
 * sane bounds and falling back to defaults for any missing/invalid field.
 */
export function resolveMatchConfig(settings: unknown): MatchConfig {
  const m =
    settings && typeof settings === "object"
      ? ((settings as Record<string, unknown>).matching as
          | Record<string, unknown>
          | undefined)
      : undefined;

  const num = (v: unknown, fallback: number): number =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;

  const minSimilarity = clamp(
    num(m?.minSimilarity, DEFAULT_MATCH_CONFIG.minSimilarity),
    0,
    1,
  );
  const likelySimilarity = clamp(
    num(m?.likelySimilarity, DEFAULT_MATCH_CONFIG.likelySimilarity),
    minSimilarity,
    1,
  );
  const maxResults = Math.round(
    clamp(num(m?.maxResults, DEFAULT_MATCH_CONFIG.maxResults), 1, MAX_RESULTS_CAP),
  );

  return { minSimilarity, likelySimilarity, maxResults };
}

/** Cosine distance (pgvector `<=>`, range 0..2) → similarity in −1..1. */
export function distanceToSimilarity(distance: number): number {
  return 1 - distance;
}

/**
 * Bucket a similarity against the config. Returns `null` when it is below the
 * minimum — the caller drops it ("no confident match" rather than a bad result).
 */
export function bucketForSimilarity(
  similarity: number,
  config: MatchConfig,
): ConfidenceBucket | null {
  if (similarity < config.minSimilarity) return null;
  return similarity >= config.likelySimilarity ? "likely" : "possible";
}

/**
 * Mask an item id into a short, stable, non-reversible reference. Not a security
 * boundary on its own (the server simply never sends the real id / name), just a
 * human-friendly handle for the claim flow.
 */
export function maskReference(itemId: string): string {
  let hash = 0;
  for (let i = 0; i < itemId.length; i += 1) {
    hash = (hash * 31 + itemId.charCodeAt(i)) >>> 0;
  }
  return `M-${hash.toString(36).toUpperCase().padStart(7, "0").slice(-7)}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}
