import "server-only";

import { logError } from "@/server/services/logger";

import { RedisSortedSetStore } from "./redis";
import { consumeSlidingWindow, type SortedSetStore } from "./sliding-window";

/**
 * Public search rate limiting (SPEC §10.3, AGENT.md §5; issue #9).
 *
 * `/api/search/*` is UNAUTHENTICATED and each call runs an embedding + a KNN, so
 * it must be throttled per source IP to blunt scraping / cost-amplification.
 * Keyed per tenant + IP so one tenant's traffic can't exhaust another's budget.
 *
 * AVAILABILITY: like the login limiter, this FAILS OPEN on a Redis outage — a
 * cache blip must not take public search down. Errors are logged for alerting.
 */

export const SEARCH_IP_LIMIT = 30;
export const SEARCH_WINDOW_MS = 60 * 1000; // 1 minute

function searchKey(tenantId: string, ip: string): string {
  return `rl:search:${tenantId}:${ip}`;
}

export interface SearchRateDeps {
  store?: SortedSetStore;
  now?: number;
}

export interface SearchGateResult {
  allowed: boolean;
  retryAfterMs: number;
}

/**
 * Gate a public search. Consumes one slot on the per-tenant-per-IP window. Fails
 * OPEN on any store error.
 */
export async function checkSearchRateLimit(
  input: { tenantId: string; ip: string },
  deps: SearchRateDeps = {},
): Promise<SearchGateResult> {
  const store = deps.store ?? new RedisSortedSetStore();
  const now = deps.now ?? Date.now();
  try {
    const r = await consumeSlidingWindow(
      store,
      searchKey(input.tenantId, input.ip),
      { limit: SEARCH_IP_LIMIT, windowMs: SEARCH_WINDOW_MS },
      now,
    );
    return { allowed: r.allowed, retryAfterMs: r.retryAfterMs };
  } catch (err) {
    logError("rate-limit", err, { gate: "search", action: "failed-open" });
    return { allowed: true, retryAfterMs: 0 };
  }
}
