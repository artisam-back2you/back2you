"use client";

import { useEffect, useState } from "react";

import StatTile from "@/components/dashboard/StatTile";
import type { ClaimsReport, CountBucket, InventoryReport } from "@/lib/reports";

/**
 * Reports dashboard (SPEC §12; issue #16). Renders the inventory + claims reports
 * with CSV export, and — for Admins — a read-only audit trail. All data comes
 * from the tenant-scoped, RBAC-gated `/api/reports/*` endpoints.
 */

interface AuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string | null;
  diff: unknown;
  ip: string | null;
  createdAt: string;
}

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()).data as T;
  } catch {
    return null;
  }
}

export default function ReportsView({ canViewAudit }: { canViewAudit: boolean }) {
  const [inventory, setInventory] = useState<InventoryReport | null>(null);
  const [claims, setClaims] = useState<ClaimsReport | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [inv, clm, aud] = await Promise.all([
        getJson<InventoryReport>("/api/reports/inventory"),
        getJson<ClaimsReport>("/api/reports/claims"),
        canViewAudit ? getJson<AuditEntry[]>("/api/reports/audit") : Promise.resolve<AuditEntry[]>([]),
      ]);
      if (!active) return;
      setInventory(inv);
      setClaims(clm);
      setAudit(aud ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [canViewAudit]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex flex-wrap items-center justify-between gap-stack-md">
        <div>
          <h1 className="flex items-center gap-base text-2xl font-bold tracking-tight text-on-surface">
            <span className="material-symbols-outlined text-primary" aria-hidden>monitoring</span>
            Reports
          </h1>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            Inventory health, claim throughput, and the audit trail.
          </p>
        </div>
        <div className="flex flex-wrap gap-stack-sm">
          <a href="/api/reports/export?type=inventory" className="inline-flex items-center gap-base rounded-full border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95">
            <span className="material-symbols-outlined text-base" aria-hidden>download</span>
            Inventory CSV
          </a>
          <a href="/api/reports/export?type=claims" className="inline-flex items-center gap-base rounded-full border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95">
            <span className="material-symbols-outlined text-base" aria-hidden>download</span>
            Claims CSV
          </a>
        </div>
      </header>

      {loading ? (
        <p className="text-sm text-on-surface-variant">Loading reports…</p>
      ) : (
        <>
          {/* Inventory */}
          <section className="flex flex-col gap-stack-md">
            <h2 className="text-sm font-bold uppercase tracking-wide text-on-surface-variant">Inventory</h2>
            {inventory ? (
              <>
                <div className="grid gap-stack-md sm:grid-cols-2 lg:grid-cols-4">
                  <StatTile label="Active items" value={inventory.total} icon="inventory_2" tone="primary" />
                  <StatTile label="Available" value={inventory.byStatus.AVAILABLE ?? 0} icon="check_circle" tone="available" />
                  <StatTile label={`Aging (>30d)`} value={inventory.aging} icon="hourglass_bottom" tone="pending" />
                  <StatTile label="Returned today" value={inventory.returnedToday} icon="assignment_turned_in" tone="returned" />
                </div>
                <div className="grid gap-gutter md:grid-cols-2">
                  <BreakdownCard title="By category" buckets={inventory.byCategory} />
                  <BreakdownCard title="By location" buckets={inventory.byLocation} />
                </div>
              </>
            ) : (
              <ReportError />
            )}
          </section>

          {/* Claims */}
          <section className="flex flex-col gap-stack-md">
            <h2 className="text-sm font-bold uppercase tracking-wide text-on-surface-variant">Claims</h2>
            {claims ? (
              <div className="grid gap-stack-md sm:grid-cols-2 lg:grid-cols-4">
                <StatTile label="Total claims" value={claims.total} icon="assignment" tone="primary" />
                <StatTile label="Collected" value={claims.collected} icon="inventory" tone="returned" />
                <StatTile label="Rejection rate" value={`${Math.round(claims.rejectionRate * 100)}%`} icon="thumb_down" tone="pending" />
                <StatTile label="Avg time to return" value={claims.avgTimeToReturnHours == null ? "—" : `${claims.avgTimeToReturnHours}h`} icon="schedule" tone="available" />
              </div>
            ) : (
              <ReportError />
            )}
          </section>

          {/* Audit (Admin only) */}
          {canViewAudit ? (
            <section className="flex flex-col gap-stack-md">
              <h2 className="text-sm font-bold uppercase tracking-wide text-on-surface-variant">Audit trail</h2>
              <div className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
                {audit.length === 0 ? (
                  <p className="p-6 text-sm text-on-surface-variant">No audit entries yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-outline-variant bg-surface-container text-[11px] uppercase tracking-wide text-on-surface-variant">
                          <th className="px-4 py-3 font-semibold">When</th>
                          <th className="px-4 py-3 font-semibold">Actor</th>
                          <th className="px-4 py-3 font-semibold">Action</th>
                          <th className="px-4 py-3 font-semibold">Entity</th>
                          <th className="px-4 py-3 font-semibold">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {audit.map((a) => (
                          <tr key={a.id} className="align-top">
                            <td className="whitespace-nowrap px-4 py-2 text-on-surface-variant">{dateFmt.format(new Date(a.createdAt))}</td>
                            <td className="px-4 py-2 text-on-surface">{a.actorName ?? "—"}</td>
                            <td className="px-4 py-2 font-mono text-xs text-on-surface">{a.action}</td>
                            <td className="px-4 py-2 text-on-surface-variant">
                              {a.entityType}
                              {a.entityId ? <span className="block font-mono text-[10px] text-outline">{a.entityId}</span> : null}
                            </td>
                            <td className="px-4 py-2 font-mono text-xs text-on-surface-variant">{a.ip ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function BreakdownCard({ title, buckets }: { title: string; buckets: CountBucket[] }) {
  const max = buckets.reduce((m, b) => Math.max(m, b.count), 0) || 1;
  return (
    <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
      <h3 className="text-sm font-semibold text-on-surface">{title}</h3>
      {buckets.length === 0 ? (
        <p className="mt-stack-md text-sm text-on-surface-variant">No data.</p>
      ) : (
        <ul className="mt-stack-md flex flex-col gap-stack-sm">
          {buckets.slice(0, 8).map((b) => (
            <li key={b.key} className="flex items-center gap-stack-md text-sm">
              <span className="w-28 shrink-0 truncate capitalize text-on-surface-variant" title={b.key}>{b.key}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-container">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${(b.count / max) * 100}%` }} />
              </span>
              <span className="w-8 shrink-0 text-right font-semibold text-on-surface">{b.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportError() {
  return (
    <div className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container">
      Couldn&apos;t load this report.
    </div>
  );
}
