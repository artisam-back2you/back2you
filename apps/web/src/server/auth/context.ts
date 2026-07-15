import "server-only";

import { createHash } from "node:crypto";

import type { Role } from "@/generated/prisma/enums";
import { prisma } from "@/server/db";

/**
 * Server-only auth context: resolve the current user from the session store
 * (AGENT.md §3, §5; SPEC §9). This is the seam the whole DAL builds on — a
 * request's `{ userId, role, tenantId }` is derived HERE from the server session,
 * never from client input.
 *
 * ── Issue-#4 seam note ──────────────────────────────────────────────────────
 * Session *issuance* (login) lands with issue #5. This module implements session
 * *resolution* only: hash the opaque cookie token, look up the `Session` row,
 * verify expiry + user active, and project `{ userId, role, tenantId }`. It is
 * valid for there to be no way to CREATE a session yet — `getCurrentUser()`
 * simply returns `null` (fail closed) when no valid session is present.
 *
 * Testability: the pure resolver `resolveCurrentUser(deps)` takes its cookie
 * token and Prisma reader as dependencies, so unit tests can supply a fake user
 * context WITHOUT a real cookie or database.
 */

/** The minimal, trusted identity derived from the server session. */
export interface AuthUser {
  userId: string;
  role: Role;
  /** `null` for SuperAdmin (global, not tenant-scoped). */
  tenantId: string | null;
}

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? "b2y_session";

/**
 * Hash the opaque session token exactly as it is stored in `Session.id`
 * (SPEC §9: only the SHA-256 hash of the token is persisted — never the token).
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The subset of Prisma used for session resolution — keeps the resolver mockable. */
export interface SessionReader {
  session: {
    findUnique(args: {
      where: { id: string };
      include: { user: true };
    }): Promise<{
      id: string;
      expiresAt: Date;
      user: {
        id: string;
        role: Role;
        tenantId: string | null;
        isActive: boolean;
      } | null;
    } | null>;
  };
}

export interface ResolveDeps {
  /** Returns the raw opaque session token from the request, or null if absent. */
  getToken: () => Promise<string | null> | string | null;
  prisma: SessionReader;
  /** Injectable clock for deterministic expiry tests. Defaults to now. */
  now?: Date;
}

/**
 * Pure, dependency-injected session resolver. Returns the authenticated user or
 * `null`. Fails closed on every anomaly (no token, unknown/expired session,
 * deactivated user).
 */
export async function resolveCurrentUser(
  deps: ResolveDeps,
): Promise<AuthUser | null> {
  const token = await deps.getToken();
  if (!token) return null;

  const id = hashSessionToken(token);
  const session = await deps.prisma.session.findUnique({
    where: { id },
    include: { user: true },
  });

  if (!session) return null;

  const now = deps.now ?? new Date();
  if (session.expiresAt.getTime() <= now.getTime()) return null;

  const user = session.user;
  if (!user || !user.isActive) return null;

  return { userId: user.id, role: user.role, tenantId: user.tenantId };
}

/**
 * Read the opaque session token from the request cookies. Dynamically imports
 * `next/headers` so this module can be loaded (and unit-tested) outside a Next
 * request scope without pulling the request-API machinery.
 */
async function readSessionCookie(): Promise<string | null> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

/**
 * Test seam: when set, `getCurrentUser()` delegates to this resolver instead of
 * reading the real cookie + database. Enables the DAL to be unit-tested with a
 * fake user context and no cookie/DB. Never call from production code paths.
 */
let testResolver: (() => Promise<AuthUser | null>) | null = null;

/** @internal test-only. Inject a fake current-user resolver. */
export function __setTestCurrentUser(
  resolver: (() => Promise<AuthUser | null>) | AuthUser | null,
): void {
  if (resolver === null) {
    testResolver = async () => null;
  } else if (typeof resolver === "function") {
    testResolver = resolver;
  } else {
    testResolver = async () => resolver;
  }
}

/** @internal test-only. Remove the injected resolver (restore real behaviour). */
export function __clearTestCurrentUser(): void {
  testResolver = null;
}

/**
 * Resolve the current authenticated user for the live request, or `null`.
 *
 * Production path: read the session cookie → hash → look up `Session` → verify.
 * Test path: if a test resolver was injected via `__setTestCurrentUser`, use it.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  if (testResolver) return testResolver();
  return resolveCurrentUser({
    getToken: readSessionCookie,
    prisma,
  });
}
