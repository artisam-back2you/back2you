import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import type { BrandColors } from "@/lib/theme";
import type { TenantBranding } from "@/lib/schemas/tenant";
import { getRedis } from "@/server/rate-limit/redis";
import { prisma as realPrisma } from "@/server/db";

/**
 * Tenant branding cache (SPEC §17.7; AGENT.md §12 "cache tenant branding/settings
 * in Redis, invalidate on update"; issue #15).
 *
 * The root layout resolves the active tenant on EVERY request to inject its
 * theme — reading `Tenant.brandColors` from Postgres each time would put a query
 * on the hot path of literally every page. This read-through cache keeps the
 * small, rarely-changing branding record in Redis (short TTL) and the DAL calls
 * `invalidateTenantBranding` on save so a re-skin shows up immediately.
 *
 * Branding is PUBLIC by nature (it IS the visible skin), so this path is
 * unauthenticated and takes an explicit resolved `tenantId`. It FAILS OPEN: any
 * Redis problem (down, no `REDIS_URL`, parse error) falls back to a direct DB
 * read, and a DB failure returns `null` — a cache/skin issue must never take a
 * page down; the worst case is the reference theme renders.
 */

const KEY_PREFIX = "b2y:branding:";
const TTL_SECONDS = 300;

/** Minimal Redis surface used here — keeps the cache unit-testable with a fake. */
export interface BrandingCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", ttl: number): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

export interface BrandingCacheDeps {
  prisma?: PrismaClient;
  /** Injected store for tests; in prod we lazily build one from `ioredis`. */
  store?: BrandingCacheStore | null;
}

/**
 * Resolve the Redis-backed store, or `null` when Redis is unavailable (no
 * `REDIS_URL`, or the connection can't be built). Never throws — the caller
 * treats `null` as "cache disabled, read straight through".
 */
function resolveStore(deps: BrandingCacheDeps): BrandingCacheStore | null {
  if (deps.store !== undefined) return deps.store; // test seam (may be null)
  if (!process.env.REDIS_URL) return null;
  try {
    // Reuse the shared limiter connection (ioredis: get/set-EX/del) — no second
    // socket. `getRedis` is lazy, so importing it costs nothing until here.
    return getRedis() as unknown as BrandingCacheStore;
  } catch {
    return null;
  }
}

function keyFor(tenantId: string): string {
  return `${KEY_PREFIX}${tenantId}`;
}

/** Read a tenant's branding straight from the DB (no cache). Fails open to null. */
async function readFromDb(
  tenantId: string,
  prisma: PrismaClient,
): Promise<TenantBranding | null> {
  try {
    const row = await prisma.tenant.findFirst({
      where: { id: tenantId, disabledAt: null },
      select: { displayName: true, brandColors: true, logoUrl: true, fontFamily: true },
    });
    if (!row) return null;
    const bc = row.brandColors;
    const brandColors =
      bc && typeof bc === "object" && !Array.isArray(bc) && typeof (bc as Record<string, unknown>).primary === "string"
        ? (bc as unknown as BrandColors)
        : null;
    return {
      displayName: row.displayName,
      brandColors,
      logoUrl: row.logoUrl,
      fontFamily: row.fontFamily,
    };
  } catch {
    return null; // a branding read must never take a page down
  }
}

/**
 * Get a tenant's branding, read-through Redis. Cache hit → parse + return; miss →
 * DB read, populate the cache (best-effort), return. Any Redis error degrades to
 * a direct DB read.
 */
export async function getTenantBranding(
  tenantId: string,
  deps: BrandingCacheDeps = {},
): Promise<TenantBranding | null> {
  const prisma = deps.prisma ?? realPrisma;
  const store = resolveStore(deps);
  const key = keyFor(tenantId);

  if (store) {
    try {
      const cached = await store.get(key);
      if (cached !== null) return JSON.parse(cached) as TenantBranding;
    } catch {
      /* fall through to DB */
    }
  }

  const branding = await readFromDb(tenantId, prisma);

  if (store && branding) {
    try {
      await store.set(key, JSON.stringify(branding), "EX", TTL_SECONDS);
    } catch {
      /* best-effort populate */
    }
  }

  return branding;
}

/** Invalidate a tenant's cached branding after a save. Best-effort (never throws). */
export async function invalidateTenantBranding(
  tenantId: string,
  deps: BrandingCacheDeps = {},
): Promise<void> {
  const store = resolveStore(deps);
  if (!store) return;
  try {
    await store.del(keyFor(tenantId));
  } catch {
    /* a stale cache entry will expire via TTL anyway */
  }
}
