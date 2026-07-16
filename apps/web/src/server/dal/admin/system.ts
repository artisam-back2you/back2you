import "server-only";

import { env } from "@/lib/env";
import { isSuperAdmin } from "@/server/auth/rbac";

import { requireContext, type DalDeps } from "../context";
import { ForbiddenError } from "../errors";

/**
 * SuperAdmin global-system view (SPEC §8.3, §10.6; issue #17). Non-sensitive
 * platform configuration + rollup counts for the `/admin/system` page. Reads the
 * validated `env` module (never `process.env`), so NO secret is ever surfaced —
 * only the embedding model NAME/dimension and whether integrations are
 * configured (booleans), plus health.
 */

export interface SystemInfo {
  environment: string;
  embedding: { model: string; dimension: number; configured: boolean };
  integrations: { maps: boolean; email: boolean; meta: boolean };
  totals: { tenants: number; activeTenants: number; users: number; items: number };
  time: string;
}

export async function adminSystemInfo(deps?: DalDeps): Promise<SystemInfo> {
  const ctx = await requireContext(deps);
  if (!isSuperAdmin(ctx.user)) throw new ForbiddenError();

  const [tenants, activeTenants, users, items] = await Promise.all([
    ctx.prisma.tenant.count(),
    ctx.prisma.tenant.count({ where: { disabledAt: null } }),
    ctx.prisma.user.count(),
    ctx.prisma.item.count(),
  ]);

  return {
    environment: env.NODE_ENV,
    embedding: {
      model: env.VOYAGE_EMBED_MODEL,
      dimension: env.VOYAGE_EMBED_DIM,
      configured: Boolean(env.VOYAGE_API_KEY),
    },
    integrations: {
      maps: Boolean(env.MAP_TILE_KEY),
      email: Boolean(env.SMTP_HOST),
      meta: Boolean(env.META_APP_SECRET),
    },
    totals: { tenants, activeTenants, users, items },
    time: new Date().toISOString(),
  };
}
