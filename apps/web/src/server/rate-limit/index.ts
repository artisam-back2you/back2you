import "server-only";

/**
 * Redis sliding-window rate limiting (SPEC §9, AGENT.md §5).
 *
 * `sliding-window.ts` is the pure algorithm over a tiny sorted-set interface;
 * `redis.ts` is the ioredis adapter; `login.ts` is the login-specific policy
 * (per-IP throttle + per-username failure lockout, fail-open on outage). Reusable
 * for the search / webhook / tracker limiters that later epics add.
 */

export {
  consumeSlidingWindow,
  peekSlidingWindow,
  recordHit,
  type SortedSetStore,
  type WindowConfig,
  type RateLimitResult,
} from "./sliding-window";
export { getRedis, RedisSortedSetStore } from "./redis";
export {
  checkLoginRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
  LOGIN_IP_LIMIT,
  LOGIN_FAILURE_LIMIT,
  LOGIN_WINDOW_MS,
  type LoginGateResult,
  type LoginRateDeps,
} from "./login";
