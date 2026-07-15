import { describe, expect, it } from "vitest";

import { hashSessionToken, resolveCurrentUser } from "./context";
import {
  createSession,
  destroySession,
  refreshSession,
  rotateSession,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  type SessionRow,
  type SessionStore,
} from "./session";
import { Role } from "@/generated/prisma/enums";

/**
 * Session issuance / refresh / rotation / destruction (SPEC §9). All exercised
 * against an in-memory fake store with an injected clock — no database.
 *
 * The load-bearing property: an issued token, stored only as its SHA-256 hash,
 * round-trips back through the EXISTING resolver in context.ts (create ⇄ resolve
 * use the same hashing).
 */

interface StoredRow extends SessionRow {
  ip: string | null;
  userAgent: string | null;
}

/** Minimal in-memory Session table implementing the writer + reader surface. */
function fakeStore(now: Date) {
  const rows = new Map<string, StoredRow>();
  const store: SessionStore = {
    session: {
      async create({ data }) {
        const row: StoredRow = {
          id: data.id,
          userId: data.userId,
          expiresAt: data.expiresAt,
          createdAt: now,
          ip: data.ip ?? null,
          userAgent: data.userAgent ?? null,
        };
        rows.set(row.id, row);
        return row;
      },
      async findUnique({ where }) {
        return rows.get(where.id) ?? null;
      },
      async update({ where, data }) {
        const row = rows.get(where.id);
        if (!row) throw new Error("no such row");
        row.expiresAt = data.expiresAt;
        return row;
      },
      async deleteMany({ where }) {
        let count = 0;
        for (const [id, row] of rows) {
          if (where.id && row.id !== where.id) continue;
          if (where.userId && row.userId !== where.userId) continue;
          rows.delete(id);
          count++;
        }
        return { count };
      },
    },
  };
  return { store, rows };
}

const activeUser = {
  id: "u1",
  role: Role.STAFF,
  tenantId: "t1",
  isActive: true,
};

describe("createSession()", () => {
  it("stores ONLY the token hash and sets a 7d idle expiry", async () => {
    const now = new Date("2026-07-15T00:00:00Z");
    const { store, rows } = fakeStore(now);
    const { token, expiresAt } = await createSession(
      { userId: "u1" },
      { prisma: store, now, generateToken: () => "raw-token" },
    );

    expect(token).toBe("raw-token");
    // The persisted key is the hash — the raw token is never stored.
    expect(rows.has(hashSessionToken("raw-token"))).toBe(true);
    expect(rows.has("raw-token")).toBe(false);
    expect(expiresAt.getTime()).toBe(now.getTime() + SESSION_IDLE_TTL_MS);
  });

  it("issues a token that round-trips through the existing resolver", async () => {
    const now = new Date("2026-07-15T00:00:00Z");
    const { store, rows } = fakeStore(now);
    const { token } = await createSession(
      { userId: "u1" },
      { prisma: store, now, generateToken: () => "opaque" },
    );

    // Adapt the fake into the resolver's SessionReader shape (include user).
    const resolved = await resolveCurrentUser({
      getToken: () => token,
      now,
      prisma: {
        session: {
          async findUnique({ where }) {
            const row = rows.get(where.id);
            if (!row) return null;
            return { id: row.id, expiresAt: row.expiresAt, user: activeUser };
          },
        },
      },
    });
    expect(resolved).toEqual({ userId: "u1", role: Role.STAFF, tenantId: "t1" });
  });

  it("generates high-entropy, distinct tokens by default", async () => {
    const now = new Date();
    const { store } = fakeStore(now);
    const a = await createSession({ userId: "u1" }, { prisma: store, now });
    const b = await createSession({ userId: "u1" }, { prisma: store, now });
    expect(a.token).not.toBe(b.token);
    expect(a.token.length).toBeGreaterThanOrEqual(42); // 32 bytes base64url
  });
});

describe("refreshSession() — sliding + absolute expiry", () => {
  it("slides the idle window forward on activity", async () => {
    const t0 = new Date("2026-07-15T00:00:00Z");
    const { store } = fakeStore(t0);
    const { token } = await createSession(
      { userId: "u1" },
      { prisma: store, now: t0, generateToken: () => "tok" },
    );

    const later = new Date(t0.getTime() + 24 * 60 * 60 * 1000); // +1 day
    const next = await refreshSession(token, { prisma: store, now: later });
    expect(next?.getTime()).toBe(later.getTime() + SESSION_IDLE_TTL_MS);
  });

  it("never extends past the absolute 30d deadline, even when kept active", async () => {
    const t0 = new Date("2026-07-15T00:00:00Z");
    const DAY = 24 * 60 * 60 * 1000;
    const { store } = fakeStore(t0);
    const { token } = await createSession(
      { userId: "u1" },
      { prisma: store, now: t0, generateToken: () => "tok" },
    );

    // Keep it continuously active by refreshing every 5 days (< 7d idle) so it
    // never lapses — proving the ABSOLUTE cap, not the idle window, bounds it.
    let last: Date | null = null;
    for (let day = 5; day <= 29; day += 5) {
      last = await refreshSession(token, {
        prisma: store,
        now: new Date(t0.getTime() + day * DAY),
      });
      expect(last).not.toBeNull(); // stayed alive throughout
    }
    // Final refresh (day 29) would slide to day 36, but the cap is t0 + 30d.
    expect(last?.getTime()).toBe(t0.getTime() + SESSION_ABSOLUTE_TTL_MS);
  });

  it("refuses to revive an already-expired session", async () => {
    const t0 = new Date("2026-07-15T00:00:00Z");
    const { store } = fakeStore(t0);
    const { token } = await createSession(
      { userId: "u1" },
      { prisma: store, now: t0, generateToken: () => "tok" },
    );
    const wayLater = new Date(t0.getTime() + 8 * 24 * 60 * 60 * 1000); // past idle
    const next = await refreshSession(token, { prisma: store, now: wayLater });
    expect(next).toBeNull();
  });
});

describe("rotateSession() — privilege change", () => {
  it("issues a new token and destroys the old row", async () => {
    const now = new Date("2026-07-15T00:00:00Z");
    const { store, rows } = fakeStore(now);
    const { token: oldToken } = await createSession(
      { userId: "u1" },
      { prisma: store, now, generateToken: () => "old" },
    );

    let n = 0;
    const rotated = await rotateSession(oldToken, {
      prisma: store,
      now,
      generateToken: () => `new-${n++}`,
    });

    expect(rotated?.token).toBe("new-0");
    expect(rows.has(hashSessionToken("old"))).toBe(false); // old destroyed
    expect(rows.has(hashSessionToken("new-0"))).toBe(true); // new present
  });

  it("returns null when the old token no longer resolves", async () => {
    const now = new Date();
    const { store } = fakeStore(now);
    const rotated = await rotateSession("ghost", { prisma: store, now });
    expect(rotated).toBeNull();
  });
});

describe("destroySession() — logout", () => {
  it("deletes the row and reports it, then is idempotent", async () => {
    const now = new Date();
    const { store, rows } = fakeStore(now);
    const { token } = await createSession(
      { userId: "u1" },
      { prisma: store, now, generateToken: () => "tok" },
    );
    expect(rows.size).toBe(1);

    expect(await destroySession(token, { prisma: store, now })).toBe(true);
    expect(rows.size).toBe(0);
    // Second call is a harmless no-op (no error, no leak).
    expect(await destroySession(token, { prisma: store, now })).toBe(false);
  });
});
