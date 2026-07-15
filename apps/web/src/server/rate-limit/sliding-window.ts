import "server-only";

import { randomBytes } from "node:crypto";

/**
 * Sliding-window rate limiter (SPEC §9, AGENT.md §5).
 *
 * A log-based sliding window: each hit is a timestamped member in a sorted set.
 * On every check we drop members older than the window, count what remains, and
 * admit the request only if the count is under the limit. Unlike a fixed window
 * this has no burst-at-the-boundary flaw.
 *
 * The algorithm is a pure function over a tiny `SortedSetStore` interface, so it
 * unit-tests against an in-memory fake — no Redis. The Redis adapter lives in
 * `redis.ts`.
 */

/** The four sorted-set primitives the window needs. Maps 1:1 to Redis Z-ops. */
export interface SortedSetStore {
  /** ZREMRANGEBYSCORE key 0 cutoff — drop entries scored ≤ cutoff. */
  removeBelow(key: string, cutoff: number): Promise<void>;
  /** ZCARD key — number of entries currently in the set. */
  count(key: string): Promise<number>;
  /** ZADD key score member — record a hit at `score` (ms epoch). */
  add(key: string, score: number, member: string): Promise<void>;
  /** PEXPIRE key ms — bound the key's lifetime so idle keys self-clean. */
  expire(key: string, ms: number): Promise<void>;
  /** DEL key — drop the whole set (e.g. reset a failure log on success). */
  clear(key: string): Promise<void>;
}

export interface WindowConfig {
  /** Max hits allowed within the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Hits remaining in the window after this call (0 when blocked). */
  remaining: number;
  /** The configured limit (for headers / messaging). */
  limit: number;
  /** Milliseconds until the window frees a slot (best-effort; 0 when allowed). */
  retryAfterMs: number;
}

/**
 * Consume one slot against `key` and report whether it is allowed. Blocked calls
 * do NOT consume a slot (so a hammered key can recover exactly one window after
 * its oldest hit).
 */
export async function consumeSlidingWindow(
  store: SortedSetStore,
  key: string,
  cfg: WindowConfig,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const cutoff = now - cfg.windowMs;
  await store.removeBelow(key, cutoff);
  const count = await store.count(key);

  if (count >= cfg.limit) {
    return {
      allowed: false,
      remaining: 0,
      limit: cfg.limit,
      // Conservative: a slot frees at most one full window from now.
      retryAfterMs: cfg.windowMs,
    };
  }

  // Unique member so simultaneous hits in the same millisecond don't collide.
  const member = `${now}:${randomBytes(6).toString("hex")}`;
  await store.add(key, now, member);
  await store.expire(key, cfg.windowMs);

  return {
    allowed: true,
    remaining: cfg.limit - count - 1,
    limit: cfg.limit,
    retryAfterMs: 0,
  };
}

/**
 * Read the current hit count for `key` WITHOUT consuming a slot (used to gate on
 * a separately-recorded failure log, e.g. per-username lockout).
 */
export async function peekSlidingWindow(
  store: SortedSetStore,
  key: string,
  windowMs: number,
  now: number = Date.now(),
): Promise<number> {
  await store.removeBelow(key, now - windowMs);
  return store.count(key);
}

/** Record a hit against `key` without a limit check (e.g. log a failure). */
export async function recordHit(
  store: SortedSetStore,
  key: string,
  windowMs: number,
  now: number = Date.now(),
): Promise<void> {
  const member = `${now}:${randomBytes(6).toString("hex")}`;
  await store.add(key, now, member);
  await store.expire(key, windowMs);
}
