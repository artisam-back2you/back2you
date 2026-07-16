"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import StatusPill from "@/components/items/StatusPill";
import {
  ITEM_STATUSES,
  ITEM_STATUS_LABELS,
  isItemStatus,
  type ItemStatusValue,
} from "@/lib/item-status";

/**
 * Inventory table (SPEC §8.2 `/inventory`): filter + paginate the tenant's items,
 * export CSV, and jump to detail. All data comes from the tenant-scoped,
 * Staff-gated `/api/items` — authorization + isolation live server-side. Client
 * component for the interactive filters/pagination.
 */

interface ItemRow {
  id: string;
  name: string;
  category: string;
  status: string;
  foundAt: string;
  locationId: string | null;
}

interface Meta {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

const dateFmt = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

function buildQuery(filters: {
  q: string;
  status: string;
  category: string;
  page: number;
}): string {
  const p = new URLSearchParams();
  if (filters.q.trim()) p.set("q", filters.q.trim());
  if (filters.status) p.set("status", filters.status);
  if (filters.category.trim()) p.set("category", filters.category.trim());
  p.set("page", String(filters.page));
  p.set("pageSize", "20");
  return p.toString();
}

export default function InventoryTable() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ItemRow[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Debounce the free-text filters so we don't fire a request per keystroke.
  // Resetting page here (inside the timeout callback, not the effect body) keeps
  // us on page 1 whenever a text filter changes.
  const [debounced, setDebounced] = useState({ q: "", category: "" });
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced({ q, category });
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q, category]);

  const queryString = useMemo(
    () =>
      buildQuery({
        q: debounced.q,
        status,
        category: debounced.category,
        page,
      }),
    [debounced, status, page],
  );

  // Reload whenever the query changes. The fetch is inlined and awaits BEFORE any
  // setState (guarded by `active`) so no state is set synchronously in the effect.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/items?${queryString}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(json?.error?.message ?? "Failed to load inventory.");
          setItems([]);
          setMeta(null);
          return;
        }
        setError(null);
        setItems((json.data ?? []) as ItemRow[]);
        setMeta((json.meta ?? null) as Meta | null);
      } catch {
        if (active) {
          setError("Failed to load inventory.");
          setItems([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [queryString]);

  const exportHref = `/api/items/export?${buildQuery({
    q: debounced.q,
    status,
    category: debounced.category,
    page: 1,
  })}`;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex flex-wrap items-center justify-between gap-stack-md">
        <div>
          <h1 className="flex items-center gap-base text-2xl font-bold tracking-tight text-on-surface">
            <span className="material-symbols-outlined text-primary" aria-hidden>
              inventory_2
            </span>
            Inventory
          </h1>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            Found items logged for your organization.
          </p>
        </div>
        <div className="flex items-center gap-stack-md">
          <a
            href={exportHref}
            className="inline-flex items-center gap-base rounded-full border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              download
            </span>
            Export CSV
          </a>
          <Link
            href="/inventory/new"
            className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              add_circle
            </span>
            Add New Item
          </Link>
        </div>
      </header>

      {/* ── Filters ───────────────────────────────────────────────── */}
      <div className="grid gap-stack-md sm:grid-cols-[1fr_auto_auto]">
        <label className="relative flex items-center">
          <span
            className="material-symbols-outlined pointer-events-none absolute left-3 text-[20px] text-on-surface-variant"
            aria-hidden
          >
            search
          </span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search inventory by name"
            className="w-full rounded-full border border-outline-variant bg-surface-container-lowest py-2.5 pl-10 pr-4 text-sm text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </label>
        <input
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Category"
          aria-label="Filter by category"
          className="rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2.5 text-sm text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2.5 text-sm text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
        >
          <option value="">All statuses</option>
          {ITEM_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ITEM_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container"
        >
          {error}
        </div>
      ) : null}

      {/* ── Table ─────────────────────────────────────────────────── */}
      <section className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-outline-variant bg-surface-container text-[11px] uppercase tracking-wide text-on-surface-variant">
                <th className="px-4 py-3 font-semibold">Item</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Found</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-on-surface-variant">
                    Loading…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    <span
                      className="material-symbols-outlined mb-2 block text-4xl text-outline"
                      aria-hidden
                    >
                      inbox
                    </span>
                    <span className="text-on-surface-variant">
                      No items match these filters.
                    </span>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="transition-all hover:bg-background">
                    <td className="px-4 py-3">
                      <Link
                        href={`/inventory/${item.id}`}
                        className="font-semibold text-on-surface hover:text-primary hover:underline"
                      >
                        {item.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-on-surface-variant">
                      {item.category}
                    </td>
                    <td className="px-4 py-3 text-on-surface-variant">
                      {dateFmt.format(new Date(item.foundAt))}
                    </td>
                    <td className="px-4 py-3">
                      {isItemStatus(item.status) ? (
                        <StatusPill status={item.status as ItemStatusValue} />
                      ) : (
                        item.status
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/inventory/${item.id}`}
                        aria-label={`Open ${item.name}`}
                        className="inline-flex rounded-full p-2 text-on-surface-variant transition-all hover:bg-surface-container active:scale-95"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden>
                          chevron_right
                        </span>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* ── Pagination ──────────────────────────────────────────── */}
        {meta && meta.total > 0 ? (
          <div className="flex items-center justify-between border-t border-outline-variant px-4 py-3 text-xs text-on-surface-variant">
            <span>
              Page {meta.page} of {Math.max(meta.pageCount, 1)} · {meta.total} item
              {meta.total === 1 ? "" : "s"}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-full px-3 py-1.5 font-semibold transition-all hover:bg-surface-container active:scale-95 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={meta.page >= meta.pageCount}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-full px-3 py-1.5 font-semibold transition-all hover:bg-surface-container active:scale-95 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
