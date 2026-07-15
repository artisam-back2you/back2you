import { describe, expect, it } from "vitest";

import {
  checkLoginRateLimit,
  LOGIN_FAILURE_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_WINDOW_MS,
  recordLoginFailure,
  recordLoginSuccess,
} from "./login";
import {
  consumeSlidingWindow,
  peekSlidingWindow,
  type SortedSetStore,
} from "./sliding-window";

/**
 * Rate-limit window logic + login lockout (SPEC §9). Exercised against an
 * in-memory sorted-set fake with an injected clock — no Redis.
 */

/** Faithful in-memory implementation of the sorted-set primitives. */
function fakeStore(): SortedSetStore {
  const sets = new Map<string, { score: number; member: string }[]>();
  return {
    async removeBelow(key, cutoff) {
      const arr = sets.get(key);
      if (arr) sets.set(key, arr.filter((e) => e.score > cutoff));
    },
    async count(key) {
      return sets.get(key)?.length ?? 0;
    },
    async add(key, score, member) {
      const arr = sets.get(key) ?? [];
      arr.push({ score, member });
      sets.set(key, arr);
    },
    async expire() {
      // no-op in the fake (real Redis self-cleans; the window prunes by score)
    },
    async clear(key) {
      sets.delete(key);
    },
  };
}

describe("consumeSlidingWindow()", () => {
  it("admits up to the limit, then blocks", async () => {
    const store = fakeStore();
    const cfg = { limit: 3, windowMs: 1000 };
    const now = 10_000;
    const r1 = await consumeSlidingWindow(store, "k", cfg, now);
    const r2 = await consumeSlidingWindow(store, "k", cfg, now);
    const r3 = await consumeSlidingWindow(store, "k", cfg, now);
    const r4 = await consumeSlidingWindow(store, "k", cfg, now);

    expect([r1.allowed, r2.allowed, r3.allowed]).toEqual([true, true, true]);
    expect(r3.remaining).toBe(0);
    expect(r4.allowed).toBe(false);
    expect(r4.retryAfterMs).toBe(1000);
  });

  it("frees slots as the window slides", async () => {
    const store = fakeStore();
    const cfg = { limit: 2, windowMs: 1000 };
    await consumeSlidingWindow(store, "k", cfg, 0);
    await consumeSlidingWindow(store, "k", cfg, 500);
    // At t=600 the window [ -400, 600 ] still holds both → blocked.
    expect((await consumeSlidingWindow(store, "k", cfg, 600)).allowed).toBe(
      false,
    );
    // At t=1100 the first hit (t=0) has aged out → one slot free.
    expect((await consumeSlidingWindow(store, "k", cfg, 1100)).allowed).toBe(
      true,
    );
  });

  it("blocked calls do not consume a slot", async () => {
    const store = fakeStore();
    const cfg = { limit: 1, windowMs: 1000 };
    await consumeSlidingWindow(store, "k", cfg, 0);
    await consumeSlidingWindow(store, "k", cfg, 100); // blocked, no add
    await consumeSlidingWindow(store, "k", cfg, 200); // blocked, no add
    // Only the t=0 hit exists; it ages out at t>1000, freeing exactly one slot.
    expect((await consumeSlidingWindow(store, "k", cfg, 1001)).allowed).toBe(
      true,
    );
  });
});

describe("login gate — per-IP throttle", () => {
  it("blocks once the IP attempt limit is exceeded", async () => {
    const store = fakeStore();
    const now = 0;
    let last = { allowed: true } as { allowed: boolean; reason?: string };
    for (let i = 0; i < LOGIN_IP_LIMIT; i++) {
      last = await checkLoginRateLimit(
        { ip: "1.2.3.4", username: `u${i}` },
        { store, now },
      );
      expect(last.allowed).toBe(true);
    }
    const blocked = await checkLoginRateLimit(
      { ip: "1.2.3.4", username: "u" },
      { store, now },
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("ip");
  });
});

describe("login gate — per-username failure lockout", () => {
  it("locks a username after too many failures, independent of IP", async () => {
    const store = fakeStore();
    const now = 0;
    const username = "victim";

    // Record the failure threshold (as would happen on each wrong password),
    // each from a DIFFERENT IP so the IP window never trips — proving the
    // username lockout is what fires.
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i++) {
      await recordLoginFailure({ username }, { store, now });
    }

    const gate = await checkLoginRateLimit(
      { ip: "9.9.9.9", username },
      { store, now },
    );
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toBe("lockout");
  });

  it("a successful login clears the failure counter", async () => {
    const store = fakeStore();
    const now = 0;
    const username = "recovers";
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i++) {
      await recordLoginFailure({ username }, { store, now });
    }
    expect(
      (await checkLoginRateLimit({ ip: "8.8.8.8", username }, { store, now }))
        .allowed,
    ).toBe(false);

    await recordLoginSuccess({ username }, { store });

    expect(
      (await checkLoginRateLimit({ ip: "8.8.8.8", username }, { store, now }))
        .allowed,
    ).toBe(true);
  });

  it("lockout lifts after the window slides past the failures", async () => {
    const store = fakeStore();
    const username = "timeout";
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i++) {
      await recordLoginFailure({ username }, { store, now: 0 });
    }
    // Just after the window, the peek prunes the aged failures → unlocked.
    const after = LOGIN_WINDOW_MS + 1;
    const remaining = await peekSlidingWindow(
      store,
      `rl:login:fail:${username}`,
      LOGIN_WINDOW_MS,
      after,
    );
    expect(remaining).toBe(0);
  });

  it("case variations of a username share one lockout counter", async () => {
    const store = fakeStore();
    const now = 0;
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i++) {
      await recordLoginFailure({ username: "MixedCase" }, { store, now });
    }
    const gate = await checkLoginRateLimit(
      { ip: "7.7.7.7", username: "mixedcase" },
      { store, now },
    );
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toBe("lockout");
  });

  it("fails open when the store throws (availability over strictness)", async () => {
    const throwing: SortedSetStore = {
      removeBelow: async () => {
        throw new Error("redis down");
      },
      count: async () => 0,
      add: async () => {},
      expire: async () => {},
      clear: async () => {},
    };
    const gate = await checkLoginRateLimit(
      { ip: "1.1.1.1", username: "x" },
      { store: throwing },
    );
    expect(gate.allowed).toBe(true);
  });
});
