import "server-only";

import { logError } from "@/server/services/logger";

import { RedisSortedSetStore } from "./redis";
import { consumeSlidingWindow, type SortedSetStore } from "./sliding-window";

/**
 * Tracker registration rate limiting (SPEC §10.5, AGENT.md §5; issue #12).
 *
 * `POST /api/trackers/:code/register` is authenticated but still a WRITE that
 * claims ownership of a code — it must be throttled per source IP to blunt
 * enumeration / mass-registration attempts against issued-but-unregistered
 * codes. Keyed per IP. FAILS OPEN on a Redis outage (a cache blip must not lock
 * legitimate owners out of registering).
 */

export const TRACKER_REG_IP_LIMIT = 15;
export const TRACKER_REG_WINDOW_MS = 60 * 1000; // 1 minute

function regKey(ip: string): string {
  return `rl:trackerreg:${ip}`;
}

export interface TrackerRateDeps {
  store?: SortedSetStore;
  now?: number;
}

export interface TrackerGateResult {
  allowed: boolean;
  retryAfterMs: number;
}

export async function checkTrackerRegisterRateLimit(
  input: { ip: string },
  deps: TrackerRateDeps = {},
): Promise<TrackerGateResult> {
  const store = deps.store ?? new RedisSortedSetStore();
  const now = deps.now ?? Date.now();
  try {
    const r = await consumeSlidingWindow(
      store,
      regKey(input.ip),
      { limit: TRACKER_REG_IP_LIMIT, windowMs: TRACKER_REG_WINDOW_MS },
      now,
    );
    return { allowed: r.allowed, retryAfterMs: r.retryAfterMs };
  } catch (err) {
    logError("rate-limit", err, { gate: "tracker-register", action: "failed-open" });
    return { allowed: true, retryAfterMs: 0 };
  }
}
