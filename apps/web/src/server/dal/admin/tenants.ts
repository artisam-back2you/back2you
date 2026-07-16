import "server-only";

import { Prisma } from "@/generated/prisma/client";
import {
  createTenantSchema,
  updateTenantSchema,
  type FeatureFlag,
  type Plan,
} from "@/lib/schemas/admin";
import { isSuperAdmin } from "@/server/auth/rbac";

import { requireContext, type DalDeps } from "../context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { writeAudit } from "../audit";

/**
 * SuperAdmin tenant-management DAL (SPEC §2, §8.3, §10.6; issue #17).
 *
 * The cross-tenant provisioning surface. SuperAdmin has `tenantId = null` and so
 * CANNOT use `scoped()` — every function here is SuperAdmin-gated and operates on
 * the RAW client with an EXPLICIT tenant id, exactly as AGENT.md §3 requires
 * (cross-tenant reach only through named admin functions). `plan` + feature flags
 * live in the tenant's `settings` JSON; branding stays in its own columns (#15).
 */

/** Guard: throw unless the caller is a SuperAdmin. */
function requireSuperAdmin(ctx: { user: Parameters<typeof isSuperAdmin>[0] }) {
  if (!isSuperAdmin(ctx.user)) throw new ForbiddenError();
}

const parse = <T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  input: unknown,
): T => {
  const r = schema.safeParse(input);
  if (!r.success || r.data === undefined) throw new ValidationError();
  return r.data;
};

// ── settings shape (the ops-editable half of Tenant.settings) ────────────────

export interface TenantOps {
  plan: Plan;
  featureFlags: Partial<Record<FeatureFlag, boolean>>;
}

/** Read the ops fields out of a tenant's `settings` JSON, with safe defaults. */
function readOps(settings: Prisma.JsonValue | null | undefined): TenantOps {
  const s = settings && typeof settings === "object" && !Array.isArray(settings)
    ? (settings as Record<string, unknown>)
    : {};
  const plan = (["free", "pro", "enterprise"] as const).includes(s.plan as Plan)
    ? (s.plan as Plan)
    : "free";
  const flags = s.featureFlags && typeof s.featureFlags === "object" && !Array.isArray(s.featureFlags)
    ? (s.featureFlags as Partial<Record<FeatureFlag, boolean>>)
    : {};
  return { plan, featureFlags: flags };
}

// ── projections ──────────────────────────────────────────────────────────────

export interface AdminTenantSummary {
  id: string;
  slug: string;
  displayName: string;
  host: string | null;
  disabled: boolean;
  plan: Plan;
  featureFlags: Partial<Record<FeatureFlag, boolean>>;
  createdAt: Date;
}

export interface AdminTenantDetail extends AdminTenantSummary {
  userCount: number;
  itemCount: number;
}

const TENANT_SELECT = {
  id: true,
  slug: true,
  displayName: true,
  host: true,
  settings: true,
  disabledAt: true,
  createdAt: true,
} as const;

type TenantRow = {
  id: string;
  slug: string;
  displayName: string;
  host: string | null;
  settings: Prisma.JsonValue;
  disabledAt: Date | null;
  createdAt: Date;
};

function toSummary(row: TenantRow): AdminTenantSummary {
  const ops = readOps(row.settings);
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    host: row.host,
    disabled: row.disabledAt != null,
    plan: ops.plan,
    featureFlags: ops.featureFlags,
    createdAt: row.createdAt,
  };
}

// ── reads ────────────────────────────────────────────────────────────────────

/** List every tenant on the platform (SuperAdmin). Includes disabled ones. */
export async function adminListTenants(deps?: DalDeps): Promise<AdminTenantSummary[]> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);
  const rows = (await ctx.prisma.tenant.findMany({
    select: TENANT_SELECT,
    orderBy: { createdAt: "desc" },
  })) as TenantRow[];
  return rows.map(toSummary);
}

/** One tenant's detail + usage counts (SuperAdmin). */
export async function adminGetTenant(id: string, deps?: DalDeps): Promise<AdminTenantDetail> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);
  const row = (await ctx.prisma.tenant.findUnique({
    where: { id },
    select: TENANT_SELECT,
  })) as TenantRow | null;
  if (!row) throw new NotFoundError();

  const [userCount, itemCount] = await Promise.all([
    ctx.prisma.user.count({ where: { tenantId: id } }),
    ctx.prisma.item.count({ where: { tenantId: id } }),
  ]);
  return { ...toSummary(row), userCount, itemCount };
}

// ── writes ───────────────────────────────────────────────────────────────────

/** Provision a new tenant (SuperAdmin). Slug must be unique. */
export async function adminCreateTenant(input: unknown, deps?: DalDeps): Promise<AdminTenantSummary> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);
  const { slug, displayName, host, plan } = parse(createTenantSchema, input);

  const clash = await ctx.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (clash) throw new ConflictError("That slug is already taken.");

  const ops: TenantOps = { plan, featureFlags: {} };
  const created = (await ctx.prisma.tenant.create({
    data: {
      slug,
      displayName,
      host: host ?? null,
      brandColors: { primary: "#003d9b" } as Prisma.InputJsonValue, // reference theme default
      settings: ops as unknown as Prisma.InputJsonValue,
    },
    select: TENANT_SELECT,
  })) as TenantRow;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tenant.create",
    entityType: "Tenant",
    entityId: created.id,
    diff: { slug, plan },
  });
  return toSummary(created);
}

/** Configure an existing tenant (SuperAdmin). Merges plan/flags into `settings`. */
export async function adminUpdateTenant(id: string, input: unknown, deps?: DalDeps): Promise<AdminTenantSummary> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);
  const patch = parse(updateTenantSchema, input);

  const current = (await ctx.prisma.tenant.findUnique({
    where: { id },
    select: { settings: true },
  })) as { settings: Prisma.JsonValue } | null;
  if (!current) throw new NotFoundError();

  const existing = readOps(current.settings);
  const rawSettings = current.settings && typeof current.settings === "object" && !Array.isArray(current.settings)
    ? (current.settings as Record<string, unknown>)
    : {};
  // Merge ops fields while preserving any other settings keys (thresholds, hours…).
  const nextSettings: Record<string, unknown> = {
    ...rawSettings,
    plan: patch.plan ?? existing.plan,
    featureFlags: { ...existing.featureFlags, ...(patch.featureFlags ?? {}) },
  };

  const data: Prisma.TenantUpdateInput = {
    settings: nextSettings as Prisma.InputJsonValue,
    ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
    ...(patch.host !== undefined ? { host: patch.host } : {}),
  };

  const updated = (await ctx.prisma.tenant.update({
    where: { id },
    data,
    select: TENANT_SELECT,
  })) as TenantRow;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tenant.update",
    entityType: "Tenant",
    entityId: id,
    diff: { fields: Object.keys(patch) },
  });
  return toSummary(updated);
}

/** Enable or disable (soft-delete) a tenant (SuperAdmin). */
export async function adminSetTenantDisabled(
  id: string,
  disabled: boolean,
  deps?: DalDeps,
): Promise<AdminTenantSummary> {
  const ctx = await requireContext(deps);
  requireSuperAdmin(ctx);

  const current = await ctx.prisma.tenant.findUnique({ where: { id }, select: { id: true } });
  if (!current) throw new NotFoundError();

  const updated = (await ctx.prisma.tenant.update({
    where: { id },
    data: { disabledAt: disabled ? new Date() : null },
    select: TENANT_SELECT,
  })) as TenantRow;

  await writeAudit(ctx.prisma, ctx.user, {
    action: disabled ? "tenant.disable" : "tenant.enable",
    entityType: "Tenant",
    entityId: id,
  });
  return toSummary(updated);
}
