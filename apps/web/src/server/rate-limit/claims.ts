import "server-only";

import { logError } from "@/server/services/logger";

import { RedisSortedSetStore } from "./redis";
import { consumeSlidingWindow, type SortedSetStore } from "./sliding-window";

/**
 * Public claim-initiation rate limiting (SPEC §10.4, AGENT.md §5; issue #11).
 *
 * `POST /api/claims` is UNAUTHENTICATED and WRITES (creates a guest user + a
 * claim + reserves an item), so it must be throttled per source IP to blunt spam
 * / reservation-griefing. Keyed per tenant + IP. FAILS OPEN on a Redis outage.
 */

export const CLAIM_IP_LIMIT = 10;
export const CLAIM_WINDOW_MS = 60 * 1000; // 1 minute

function claimKey(tenantId: string, ip: string): string {
  return `rl:claim:${tenantId}:${ip}`;
}

export interface ClaimRateDeps {
  store?: SortedSetStore;
  now?: number;
}

export interface ClaimGateResult {
  allowed: boolean;
  retryAfterMs: number;
}

export async function checkClaimRateLimit(
  input: { tenantId: string; ip: string },
  deps: ClaimRateDeps = {},
): Promise<ClaimGateResult> {
  const store = deps.store ?? new RedisSortedSetStore();
  const now = deps.now ?? Date.now();
  try {
    const r = await consumeSlidingWindow(
      store,
      claimKey(input.tenantId, input.ip),
      { limit: CLAIM_IP_LIMIT, windowMs: CLAIM_WINDOW_MS },
      now,
    );
    return { allowed: r.allowed, retryAfterMs: r.retryAfterMs };
  } catch (err) {
    logError("rate-limit", err, { gate: "claim", action: "failed-open" });
    return { allowed: true, retryAfterMs: 0 };
  }
}
