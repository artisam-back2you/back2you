import type { Metadata } from "next";
import Link from "next/link";

import StatTile from "@/components/dashboard/StatTile";
import StatusPill from "@/components/items/StatusPill";
import { isItemStatus } from "@/lib/item-status";
import { getInventoryStats, listItems } from "@/server/dal/items";

/**
 * `/dashboard` (SPEC §8.2) — overview stat tiles + recent activity. A server
 * component that reads through the tenant-scoped, Staff-gated DAL (authorization
 * + isolation live server-side). Rendered inside the (app) shell.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Inventory overview and recent activity.",
};

const dateFmt = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export default async function DashboardPage() {
  const [stats, recent] = await Promise.all([
    getInventoryStats(),
    listItems({ take: 8 }),
  ]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex flex-wrap items-center justify-between gap-stack-md">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-on-surface">
            Dashboard
          </h1>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            Your lost &amp; found at a glance.
          </p>
        </div>
        <Link
          href="/inventory/new"
          className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
        >
          <span className="material-symbols-outlined text-base" aria-hidden>
            add_circle
          </span>
          Add New Item
        </Link>
      </header>

      <section
        aria-label="Inventory statistics"
        className="grid gap-stack-md sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatTile label="Total items" value={stats.total} icon="inventory_2" tone="primary" />
        <StatTile label="Available" value={stats.available} icon="check_circle" tone="available" />
        <StatTile
          label="Pending claims"
          value={stats.pendingClaims}
          icon="hourglass_top"
          tone="pending"
        />
        <StatTile
          label="Returned today"
          value={stats.returnedToday}
          icon="assignment_turned_in"
          tone="returned"
        />
      </section>

      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest">
        <div className="flex items-center justify-between border-b border-outline-variant px-5 py-4">
          <h2 className="text-sm font-semibold text-on-surface">
            Recent activity
          </h2>
          <Link
            href="/inventory"
            className="text-xs font-semibold text-primary hover:underline"
          >
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="flex flex-col items-center gap-stack-md p-10 text-center">
            <span className="material-symbols-outlined text-4xl text-outline" aria-hidden>
              inbox
            </span>
            <p className="text-sm text-on-surface-variant">
              No items logged yet.{" "}
              <Link href="/inventory/new" className="font-semibold text-primary hover:underline">
                Log your first found item
              </Link>
              .
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {recent.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/inventory/${item.id}`}
                  className="flex items-center gap-stack-md px-5 py-3 transition-all hover:bg-background"
                >
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-container text-on-surface-variant"
                    aria-hidden
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      label
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-on-surface">
                      {item.name}
                    </div>
                    <div className="truncate text-xs text-on-surface-variant">
                      {item.category} · {dateFmt.format(new Date(item.foundAt))}
                    </div>
                  </div>
                  {isItemStatus(item.status) ? (
                    <StatusPill status={item.status} />
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
