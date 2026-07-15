import "server-only";

import { randomBytes } from "node:crypto";

import { hashSessionToken } from "./context";

/**
 * Server-side session issuance / rotation / destruction (SPEC §9, AGENT.md §5).
 *
 * This is the WRITE side that complements the resolver in `context.ts` (the READ
 * side). A login mints an opaque 32-byte token; only its SHA-256 hash is stored
 * as `Session.id` — the exact same `hashSessionToken()` the resolver uses, so an
 * issued token round-trips through resolution. The raw token lives only in the
 * `HttpOnly + Secure + SameSite=Lax` cookie.
 *
 * Expiry is BOTH sliding and absolute, encoded into the single `expiresAt`
 * column so the resolver's plain `expiresAt <= now` check enforces both:
 *   - at creation `expiresAt = now + IDLE` (7d),
 *   - `refreshSession()` (called on authenticated activity) advances it to
 *     `min(now + IDLE, createdAt + ABSOLUTE)` — so a session can never live past
 *     `createdAt + 30d` no matter how active it is.
 *
 * All functions take a `deps` seam (a minimal Prisma surface + injectable clock
 * and token generator) so issuance/rotation/refresh/destruction are unit-tested
 * without a database.
 */

/** Sliding idle window: a session unused for this long expires. */
export const SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
/** Absolute cap: a session can never outlive its creation by this long. */
export const SESSION_ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Opaque token entropy (SPEC §9: 32 bytes). */
const TOKEN_BYTES = 32;

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? "b2y_session";

/** A stored session row, minimal projection the writer needs. */
export interface SessionRow {
  id: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
}

/** The subset of Prisma this module uses — keeps it mockable in tests. */
export interface SessionStore {
  session: {
    create(args: {
      data: {
        id: string;
        userId: string;
        expiresAt: Date;
        ip?: string | null;
        userAgent?: string | null;
      };
    }): Promise<SessionRow>;
    findUnique(args: {
      where: { id: string };
    }): Promise<SessionRow | null>;
    update(args: {
      where: { id: string };
      data: { expiresAt: Date };
    }): Promise<SessionRow>;
    deleteMany(args: {
      where: { id?: string; userId?: string };
    }): Promise<{ count: number }>;
  };
}

export interface SessionDeps {
  prisma: SessionStore;
  /** Injectable clock for deterministic expiry tests. */
  now?: Date;
  /** Injectable token generator (tests supply a deterministic value). */
  generateToken?: () => string;
}

export interface IssuedSession {
  /** The raw opaque token — goes into the cookie, never persisted. */
  token: string;
  /** When the session (idle window) currently expires. */
  expiresAt: Date;
}

/** Generate a high-entropy, URL-safe opaque session token (32 bytes). */
export function generateSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export interface CreateSessionInput {
  userId: string;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Issue a new session for `userId`. Stores ONLY the token hash; returns the raw
 * token (for the cookie) plus its expiry.
 */
export async function createSession(
  input: CreateSessionInput,
  deps: SessionDeps,
): Promise<IssuedSession> {
  const now = deps.now ?? new Date();
  const token = (deps.generateToken ?? generateSessionToken)();
  const id = hashSessionToken(token);
  const expiresAt = new Date(now.getTime() + SESSION_IDLE_TTL_MS);

  await deps.prisma.session.create({
    data: {
      id,
      userId: input.userId,
      expiresAt,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    },
  });

  return { token, expiresAt };
}

/**
 * Slide the idle window forward on authenticated activity, capped by the
 * absolute lifetime. Returns the new `expiresAt`, or `null` if the session is
 * absent / already expired (no resurrection). Idempotent-ish: only advances.
 */
export async function refreshSession(
  token: string,
  deps: SessionDeps,
): Promise<Date | null> {
  const now = deps.now ?? new Date();
  const id = hashSessionToken(token);
  const row = await deps.prisma.session.findUnique({ where: { id } });
  if (!row) return null;
  if (row.expiresAt.getTime() <= now.getTime()) return null; // expired — don't revive

  const absoluteDeadline = row.createdAt.getTime() + SESSION_ABSOLUTE_TTL_MS;
  const slid = now.getTime() + SESSION_IDLE_TTL_MS;
  const nextExpiry = new Date(Math.min(slid, absoluteDeadline));

  // Only write if it actually advances (avoids needless updates on bursts).
  if (nextExpiry.getTime() > row.expiresAt.getTime()) {
    await deps.prisma.session.update({
      where: { id },
      data: { expiresAt: nextExpiry },
    });
    return nextExpiry;
  }
  return row.expiresAt;
}

/**
 * Rotate the session token — issue a brand-new token + row and destroy the old
 * one. MUST be called on any privilege change (role/tenant change) to defeat
 * session fixation (SPEC §9). Returns the new issued session, or `null` if the
 * old token no longer resolves to a session.
 */
export async function rotateSession(
  oldToken: string,
  deps: SessionDeps,
): Promise<IssuedSession | null> {
  const oldId = hashSessionToken(oldToken);
  const row = await deps.prisma.session.findUnique({ where: { id: oldId } });
  if (!row) return null;

  const issued = await createSession(
    { userId: row.userId },
    deps,
  );
  await deps.prisma.session.deleteMany({ where: { id: oldId } });
  return issued;
}

/**
 * Destroy a session (logout). Deletes the row by token hash. Uses `deleteMany`
 * so an unknown/already-gone token is a no-op (idempotent, no error leak).
 * Returns `true` if a row was removed.
 */
export async function destroySession(
  token: string,
  deps: SessionDeps,
): Promise<boolean> {
  const id = hashSessionToken(token);
  const { count } = await deps.prisma.session.deleteMany({ where: { id } });
  return count > 0;
}

/** Destroy ALL sessions for a user (e.g. forced logout / deactivation). */
export async function destroyAllUserSessions(
  userId: string,
  deps: SessionDeps,
): Promise<number> {
  const { count } = await deps.prisma.session.deleteMany({ where: { userId } });
  return count;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cookie helpers (live-request only; dynamically import next/headers so this
// module stays unit-testable outside a request scope).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cookie security attributes (SPEC §9, AGENT.md §5/§6):
 *   - HttpOnly  — never readable by JS (XSS can't exfiltrate the token).
 *   - Secure    — only sent over HTTPS (in production).
 *   - SameSite=Lax — mitigates CSRF for top-level cross-site navigations.
 *   - Path=/    — sent to every route.
 */
function cookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

/** Write the session token cookie on the live response. */
export async function setSessionCookie(
  token: string,
  expiresAt: Date,
): Promise<void> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
}

/** Clear the session cookie on the live response (logout). */
export async function clearSessionCookie(): Promise<void> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/** Read the raw session token from the live request cookies, or `null`. */
export async function readSessionToken(): Promise<string | null> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}
