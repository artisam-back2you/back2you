"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PLANS, type Plan } from "@/lib/schemas/admin";
import type { AdminTenantSummary } from "@/server/dal/admin/tenants";

/**
 * SuperAdmin tenant list + provisioning (issue #17). Reads server-rendered
 * `initial` data and provisions new tenants through `POST /api/admin/tenants`
 * (SuperAdmin-gated in the DAL); `router.refresh()` re-renders the server list.
 */
export default function TenantsConsole({ initial }: { initial: AdminTenantSummary[] }) {
  const router = useRouter();
  const [slug, setSlug] = useState("");
  const [displayName, setName] = useState("");
  const [plan, setPlan] = useState<Plan>("free");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/tenants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: slug.trim(), displayName: displayName.trim(), plan }),
      });
      const json = (await res.json()) as { error?: { message?: string } | null };
      if (!res.ok || json.error) {
        setError(json.error?.message ?? "Could not create tenant.");
        return;
      }
      setSlug("");
      setName("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-container-mobile py-stack-lg md:px-container-desktop">
      <h1 className="mb-stack-lg text-2xl font-bold tracking-tight text-on-surface">Tenants</h1>

      <section className="mb-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-stack-md text-sm font-bold uppercase tracking-wide text-on-surface-variant">
          Provision a tenant
        </h2>
        <div className="flex flex-wrap items-end gap-stack-md">
          <Field label="Slug">
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="acme-co"
              className="w-40 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            />
          </Field>
          <Field label="Display name">
            <input
              value={displayName}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Co"
              className="w-48 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            />
          </Field>
          <Field label="Plan">
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value as Plan)}
              className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            >
              {PLANS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            onClick={create}
            disabled={busy || slug.trim() === "" || displayName.trim() === ""}
            className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
          >
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
        {error ? <p className="mt-stack-sm text-sm font-medium text-error">{error}</p> : null}
      </section>

      <section className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-container-low text-xs uppercase tracking-wide text-on-surface-variant">
            <tr>
              <th className="px-4 py-3">Tenant</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Flags</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {initial.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-on-surface-variant">
                  No tenants yet.
                </td>
              </tr>
            ) : (
              initial.map((t) => (
                <tr key={t.id} className="border-t border-outline-variant hover:bg-surface-container-low">
                  <td className="px-4 py-3">
                    <Link href={`/admin/tenants/${t.id}`} className="font-semibold text-primary hover:underline">
                      {t.displayName}
                    </Link>
                    <div className="font-mono text-[11px] text-on-surface-variant">{t.slug}{t.host ? ` · ${t.host}` : ""}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">{t.plan}</td>
                  <td className="px-4 py-3 text-xs text-on-surface-variant">
                    {Object.entries(t.featureFlags).filter(([, v]) => v).map(([k]) => k).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        t.disabled
                          ? "bg-status-archived-bg text-status-archived-text"
                          : "bg-status-returned-bg text-status-returned-text"
                      }`}
                    >
                      {t.disabled ? "disabled" : "active"}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-stack-sm">
      <span className="text-xs font-semibold text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}
