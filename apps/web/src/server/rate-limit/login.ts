import "server-only";

import { RedisSortedSetStore } from "./redis";
import {
  consumeSlidingWindow,
  peekSlidingWindow,
  recordHit,
  type SortedSetStore,
} from "./sliding-window";

/**
 * Login rate limiting + lockout (SPEC §9, AGENT.md §5).
 *
 * Two independent guards on `POST /api/auth/login`:
 *   - **Per-IP attempt window** — caps total login attempts from one source
 *     address, throttling broad brute-force/credential-stuffing.
 *   - **Per-username failure lockout** — after N failed attempts for a username
 *     within the window, further attempts are refused until failures age out
 *     (a sliding backoff). A SUCCESS clears the counter immediately.
 *
 * The username guard keys on FAILURES only (not attempts), so a legitimate user
 * who types their password correctly is never locked out by others' noise on the
 * IP window alone.
 *
 * AVAILABILITY: the limiter is a mitigation layered on top of argon2id — not the
 * primary control. If Redis is unreachable, the gate FAILS OPEN (allows the
 * attempt) and logs, so a cache outage cannot become a total auth outage (a DoS
 * in itself). Every store error is logged for alerting.
 */

/** Per-IP: max login attempts per window. */
export const LOGIN_IP_LIMIT = 30;
/** Per-username: max failed attempts before lockout. */
export const LOGIN_FAILURE_LIMIT = 5;
/** Shared window for both guards. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function ipKey(ip: string): string {
  return `rl:login:ip:${ip}`;
}

function failKey(username: string): string {
  // Lowercase so case variations can't dodge the lockout counter.
  return `rl:login:fail:${username.trim().toLowerCase()}`;
}

export interface LoginRateDeps {
  store?: SortedSetStore;
  now?: number;
}

export interface LoginGateResult {
  allowed: boolean;
  /** Why the request was blocked (absent when allowed). */
  reason?: "ip" | "lockout";
  /** Best-effort backoff hint in milliseconds. */
  retryAfterMs: number;
}

function resolveStore(deps: LoginRateDeps): SortedSetStore {
  return deps.store ?? new RedisSortedSetStore();
}

/**
 * Gate a login attempt. Consumes one slot on the per-IP window and checks the
 * per-username failure lockout. Fails OPEN on any store error (see module note).
 */
export async function checkLoginRateLimit(
  input: { ip: string; username: string },
  deps: LoginRateDeps = {},
): Promise<LoginGateResult> {
  const store = resolveStore(deps);
  const now = deps.now ?? Date.now();

  try {
    // 1. Per-username lockout (peek only — the failure log is written elsewhere).
    const failures = await peekSlidingWindow(
      store,
      failKey(input.username),
      LOGIN_WINDOW_MS,
      now,
    );
    if (failures >= LOGIN_FAILURE_LIMIT) {
      return { allowed: false, reason: "lockout", retryAfterMs: LOGIN_WINDOW_MS };
    }

    // 2. Per-IP attempt window (consumes a slot).
    const ip = await consumeSlidingWindow(
      store,
      ipKey(input.ip),
      { limit: LOGIN_IP_LIMIT, windowMs: LOGIN_WINDOW_MS },
      now,
    );
    if (!ip.allowed) {
      return { allowed: false, reason: "ip", retryAfterMs: ip.retryAfterMs };
    }

    return { allowed: true, retryAfterMs: 0 };
  } catch (err) {
    console.error(
      "[rate-limit] login gate failed open:",
      err instanceof Error ? err.message : String(err),
    );
    return { allowed: true, retryAfterMs: 0 };
  }
}

/** Record a failed login against the per-username lockout window. */
export async function recordLoginFailure(
  input: { username: string },
  deps: LoginRateDeps = {},
): Promise<void> {
  const store = resolveStore(deps);
  const now = deps.now ?? Date.now();
  try {
    await recordHit(store, failKey(input.username), LOGIN_WINDOW_MS, now);
  } catch (err) {
    console.error(
      "[rate-limit] recordLoginFailure failed:",
      err instanceof Error ? err.message : String(err),
    );
  }
}

/** Clear the per-username failure counter after a successful login. */
export async function recordLoginSuccess(
  input: { username: string },
  deps: LoginRateDeps = {},
): Promise<void> {
  const store = resolveStore(deps);
  try {
    await store.clear(failKey(input.username));
  } catch (err) {
    console.error(
      "[rate-limit] recordLoginSuccess failed:",
      err instanceof Error ? err.message : String(err),
    );
  }
}
