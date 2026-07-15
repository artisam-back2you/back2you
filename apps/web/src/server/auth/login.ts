import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";

import {
  checkLoginRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/server/rate-limit";

import { getSessionProfile, type SessionProfile } from "./me";
import { verifyDummyPassword, verifyPassword } from "./password";
import { createSession, type IssuedSession } from "./session";

/**
 * Credential authentication (SPEC §9, AGENT.md §5).
 *
 * This is a PRE-SESSION operation — it runs before any session exists — so, like
 * the session resolver and the seed, it is one of the few places allowed to read
 * Prisma outside the tenant-scoped DAL. It resolves a username within a tenant
 * scope, verifies the argon2id hash, and returns a trusted identity or `null`.
 *
 * ── No user enumeration (the load-bearing property) ─────────────────────────
 * Unknown username, deactivated user, and wrong password ALL return `null`, and
 * ALL spend one argon2 verification (a real one for a found user, a decoy for a
 * missing/inactive one). The caller therefore has a single failure branch and a
 * single, generic error — no way to tell "no such user" from "bad password",
 * by response OR by timing.
 */

/** The trusted identity a successful authentication yields. */
export interface AuthenticatedUser {
  userId: string;
  role: Role;
  tenantId: string | null;
  username: string;
  name: string;
}

/** Row shape the lookup returns (never exposed to clients; passwordHash internal). */
interface AuthUserRow {
  id: string;
  role: Role;
  tenantId: string | null;
  username: string;
  name: string;
  passwordHash: string;
  isActive: boolean;
}

/** Minimal Prisma surface for the credential lookup — keeps it mockable. */
export interface AuthUserReader {
  user: {
    findFirst(args: {
      where: { username: string; tenantId: string | null };
    }): Promise<AuthUserRow | null>;
  };
}

export interface AuthenticateDeps {
  prisma?: AuthUserReader;
  /** Injectable verifier (defaults to the real argon2 verify). */
  verify?: (hash: string, password: string) => Promise<boolean>;
  /** Injectable decoy verifier for the not-found branch. */
  verifyDummy?: (password: string) => Promise<false>;
}

export interface AuthenticateInput {
  username: string;
  password: string;
  /** The tenant the login is scoped to; `null` targets the global SuperAdmin. */
  tenantId: string | null;
}

/**
 * Authenticate a username/password within a tenant scope. Returns the trusted
 * identity on success, or `null` on ANY failure (unknown user, inactive user,
 * or wrong password) — indistinguishably.
 */
export async function authenticate(
  input: AuthenticateInput,
  deps: AuthenticateDeps = {},
): Promise<AuthenticatedUser | null> {
  const prisma = deps.prisma ?? (await import("@/server/db")).prisma;
  const verify = deps.verify ?? verifyPassword;
  const verifyDummy = deps.verifyDummy ?? verifyDummyPassword;

  const username = input.username.trim();

  const user = await prisma.user.findFirst({
    where: { username, tenantId: input.tenantId },
  });

  // Unknown or deactivated user: spend a decoy verify so this path costs the
  // same as a real wrong-password verify, then fail identically.
  if (!user || !user.isActive) {
    await verifyDummy(input.password);
    return null;
  }

  const ok = await verify(user.passwordHash, input.password);
  if (!ok) return null;

  return {
    userId: user.id,
    role: user.role,
    tenantId: user.tenantId,
    username: user.username,
    name: user.name,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Login orchestration — shared by the route handler AND the login server action
// so the two can never diverge. Request-scoped concerns (cookie, redirect) stay
// with the caller; this returns the issued token for the caller to set.
// ─────────────────────────────────────────────────────────────────────────────

export interface PerformLoginInput {
  username: string;
  password: string;
  /** Tenant scope resolved server-side (host / ?t); null → global SuperAdmin. */
  tenantId: string | null;
  ip: string;
  userAgent: string | null;
}

export type LoginOutcome =
  | { ok: true; profile: SessionProfile; session: IssuedSession }
  | { ok: false; kind: "rate_limited"; reason: "ip" | "lockout"; retryAfterMs: number }
  | { ok: false; kind: "invalid_credentials" };

/**
 * Full login flow (SPEC §9 login flow): rate-limit → authenticate → issue
 * session → audit → clear failure counter → self-profile. On failure it records
 * the failure for lockout and returns a GENERIC outcome (no user enumeration).
 *
 * The cookie is NOT set here — the caller (route/action) sets it from
 * `session.token` in its own request scope.
 */
export async function performLogin(
  input: PerformLoginInput,
  prisma: PrismaClient,
): Promise<LoginOutcome> {
  // 1. Rate-limit gate (per-IP throttle + per-username lockout). Fails open.
  const gate = await checkLoginRateLimit({
    ip: input.ip,
    username: input.username,
  });
  if (!gate.allowed) {
    return {
      ok: false,
      kind: "rate_limited",
      reason: gate.reason ?? "ip",
      retryAfterMs: gate.retryAfterMs,
    };
  }

  // 2. Verify credentials (constant-time, no enumeration).
  const user = await authenticate(
    {
      username: input.username,
      password: input.password,
      tenantId: input.tenantId,
    },
    { prisma },
  );

  if (!user) {
    await recordLoginFailure({ username: input.username });
    // Security audit of the failed attempt. The attempted username is a safe
    // identifier for monitoring; the password is NEVER recorded.
    await prisma.auditLog
      .create({
        data: {
          tenantId: input.tenantId,
          actorUserId: null,
          action: "auth.login.failure",
          entityType: "User",
          diff: { username: input.username } as never,
          ip: input.ip,
          userAgent: input.userAgent,
        },
      })
      .catch(() => {
        /* audit must never block the auth response */
      });
    return { ok: false, kind: "invalid_credentials" };
  }

  // 3. Issue an opaque session (stores only the token hash).
  const session = await createSession(
    { userId: user.userId, ip: input.ip, userAgent: input.userAgent },
    { prisma },
  );

  // 4. Post-success bookkeeping: clear failure counter, stamp lastLoginAt, audit.
  await recordLoginSuccess({ username: input.username });
  await prisma.user
    .update({ where: { id: user.userId }, data: { lastLoginAt: new Date() } })
    .catch(() => {
      /* non-critical */
    });
  await prisma.auditLog
    .create({
      data: {
        tenantId: user.tenantId,
        actorUserId: user.userId,
        action: "auth.login.success",
        entityType: "User",
        entityId: user.userId,
        ip: input.ip,
        userAgent: input.userAgent,
      },
    })
    .catch(() => {
      /* audit must never block the auth response */
    });

  const profile = await getSessionProfile(user.userId, prisma);
  // The user was just authenticated; the profile is guaranteed present, but fall
  // back to the authenticated identity defensively rather than throwing.
  const resolved: SessionProfile = profile ?? {
    userId: user.userId,
    username: user.username,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
    tenant: null,
  };

  return { ok: true, profile: resolved, session };
}
