import "server-only";

import { logError } from "@/server/services/logger";

import { RedisSortedSetStore } from "./redis";
import { consumeSlidingWindow, type SortedSetStore } from "./sliding-window";

/**
 * Bot per-sender rate limiting (SPEC §10.7, §11; AGENT.md §5; issue #14).
 *
 * Each inbound chat message runs a search (embedding + KNN), so a single
 * external sender must be throttled to blunt spam / cost-amplification. Keyed per
 * channel + the HASHED external id (never the raw PSID/phone — matching how the
 * identity is stored). FAILS OPEN on a Redis outage, like every other limiter.
 */

export const MESSENGER_LIMIT = 20;
export const MESSENGER_WINDOW_MS = 60 * 1000; // 1 minute

function messengerKey(channel: string, externalIdHash: string): string {
  return `rl:bot:${channel}:${externalIdHash}`;
}

export interface MessengerRateDeps {
  store?: SortedSetStore;
  now?: number;
}

/** Gate one inbound message. `externalIdHash` must be the hashed id (no PII in Redis). */
export async function checkMessengerRateLimit(
  input: { channel: string; externalIdHash: string },
  deps: MessengerRateDeps = {},
): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const store = deps.store ?? new RedisSortedSetStore();
  const now = deps.now ?? Date.now();
  try {
    const r = await consumeSlidingWindow(
      store,
      messengerKey(input.channel, input.externalIdHash),
      { limit: MESSENGER_LIMIT, windowMs: MESSENGER_WINDOW_MS },
      now,
    );
    return { allowed: r.allowed, retryAfterMs: r.retryAfterMs };
  } catch (err) {
    logError("rate-limit", err, { gate: "messenger", action: "failed-open" });
    return { allowed: true, retryAfterMs: 0 };
  }
}
