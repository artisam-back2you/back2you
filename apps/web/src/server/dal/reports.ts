import "server-only";

import {
  computeClaimsReport,
  computeInventoryReport,
  type ClaimsReport,
  type InventoryReport,
} from "@/lib/reports";

import { requireCan, requireContext, type DalDeps } from "./context";

/**
 * Reports & audit-read DAL (SPEC §10.6, §12; issue #16).
 *
 * All reads go through the tenant-scoped, RBAC-gated context: inventory/claims
 * reports need `reports:view` (Staff+); the audit trail needs `audit:read`
 * (Admin+). The heavy lifting is pure (`@/lib/reports`) — the DAL only fetches
 * the tenant's rows and hands them to the aggregators, so a report can never span
 * tenants and is trivially unit-testable.
 *
 * The reports fetch the (bounded, per-tenant) rows and aggregate in-process. At
 * scale this can move to SQL `groupBy`; for the MVP a single scoped read is
 * simplest and keeps the isolation guarantees obvious.
 */

export async function inventoryReport(deps?: DalDeps): Promise<InventoryReport> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "reports:view");
  const scoped = ctx.scoped();

  const [items, locations] = await Promise.all([
    scoped.item.findMany({
      select: { status: true, category: true, locationId: true, foundAt: true, updatedAt: true },
    }),
    scoped.location.findMany({ select: { id: true, name: true } }),
  ]);

  const locNames = new Map(
    (locations as Array<{ id: string; name: string }>).map((l) => [l.id, l.name]),
  );
  return computeInventoryReport(
    items as Array<{ status: string; category: string; locationId: string | null; foundAt: Date; updatedAt: Date }>,
    locNames,
    new Date(),
  );
}

export async function claimsReport(deps?: DalDeps): Promise<ClaimsReport> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "reports:view");

  const claims = await ctx.scoped().claim.findMany({
    select: { status: true, createdAt: true, collectedAt: true },
  });
  return computeClaimsReport(
    claims as Array<{ status: string; createdAt: Date; collectedAt: Date | null }>,
  );
}

export interface AuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string | null;
  diff: unknown;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** Read the tenant's audit trail (Admin+; read-only). Newest first. */
export async function listAuditLog(
  input: { take?: number; action?: string } = {},
  deps?: DalDeps,
): Promise<AuditEntry[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "audit:read");

  const take = Math.min(Math.max(input.take ?? 100, 1), 200);
  const rows = await ctx.scoped().auditLog.findMany({
    where: { ...(input.action ? { action: input.action } : {}) },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      diff: true,
      ip: true,
      userAgent: true,
      createdAt: true,
      actor: { select: { name: true } },
    },
  });

  return (rows as Array<Record<string, unknown> & { actor: { name: string } | null }>).map(
    (r) => ({
      id: r.id as string,
      action: r.action as string,
      entityType: r.entityType as string,
      entityId: (r.entityId as string | null) ?? null,
      actorName: r.actor?.name ?? null,
      diff: r.diff ?? null,
      ip: (r.ip as string | null) ?? null,
      userAgent: (r.userAgent as string | null) ?? null,
      createdAt: r.createdAt as Date,
    }),
  );
}

// ── CSV export rows (Staff+; tenant-scoped) ──────────────────────────────────

export interface InventoryExportRow {
  id: string;
  name: string;
  category: string;
  status: string;
  location: string;
  foundAt: string;
  createdAt: string;
}

export async function inventoryExportRows(deps?: DalDeps): Promise<InventoryExportRow[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "reports:view");
  const scoped = ctx.scoped();
  const [items, locations] = await Promise.all([
    scoped.item.findMany({
      orderBy: [{ foundAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, category: true, status: true, locationId: true, foundAt: true, createdAt: true },
    }),
    scoped.location.findMany({ select: { id: true, name: true } }),
  ]);
  const locNames = new Map(
    (locations as Array<{ id: string; name: string }>).map((l) => [l.id, l.name]),
  );
  return (items as Array<{ id: string; name: string; category: string; status: string; locationId: string | null; foundAt: Date; createdAt: Date }>).map(
    (i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      status: i.status,
      location: i.locationId ? (locNames.get(i.locationId) ?? "") : "",
      foundAt: i.foundAt.toISOString(),
      createdAt: i.createdAt.toISOString(),
    }),
  );
}

export interface ClaimsExportRow {
  referenceCode: string;
  status: string;
  itemName: string;
  itemCategory: string;
  claimant: string;
  createdAt: string;
  collectedAt: string;
}

export async function claimsExportRows(deps?: DalDeps): Promise<ClaimsExportRow[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "reports:view");
  const rows = await ctx.scoped().claim.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      referenceCode: true,
      status: true,
      createdAt: true,
      collectedAt: true,
      item: { select: { name: true, category: true } },
      claimant: { select: { name: true } },
    },
  });
  return (rows as Array<{ referenceCode: string; status: string; createdAt: Date; collectedAt: Date | null; item: { name: string; category: string }; claimant: { name: string } | null }>).map(
    (c) => ({
      referenceCode: c.referenceCode,
      status: c.status,
      itemName: c.item.name,
      itemCategory: c.item.category,
      claimant: c.claimant?.name ?? "",
      createdAt: c.createdAt.toISOString(),
      collectedAt: c.collectedAt ? c.collectedAt.toISOString() : "",
    }),
  );
}
