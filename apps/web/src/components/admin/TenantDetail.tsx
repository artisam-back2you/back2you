"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FEATURE_FLAGS, PLANS, type FeatureFlag, type Plan } from "@/lib/schemas/admin";
import type { AdminTenantDetail } from "@/server/dal/admin/tenants";

/**
 * SuperAdmin tenant configuration (issue #17). Edits display name, custom host,
 * plan, and feature flags via `PATCH /api/admin/tenants/:id`, and toggles
 * enable/disable via `POST …/status` — both SuperAdmin-gated in the DAL.
 */
export default function TenantDetail({ tenant }: { tenant: AdminTenantDetail }) {
  const router = useRouter();
  const [displayName, setName] = useState(tenant.displayName);
  const [host, setHost] = useState(tenant.host ?? "");
  const [plan, setPlan] = useState<Plan>(tenant.plan);
  const [flags, setFlags] = useState<Partial<Record<FeatureFlag, boolean>>>(tenant.featureFlags);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/tenants/${tenant.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          host: host.trim() === "" ? null : host.trim(),
          plan,
          featureFlags: flags,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } | null };
      setMsg(res.ok && !json.error ? "Saved ✓" : (json.error?.message ?? "Save failed"));
      if (res.ok && !json.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleDisabled() {
    setBusy(true);
    setMsg(null);
    try {
      await fetch(`/api/admin/tenants/${tenant.id}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ disabled: !tenant.disabled }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-container-mobile py-stack-lg md:px-container-desktop">
      <Link href="/admin/tenants" className="text-xs font-medium text-on-surface-variant hover:text-on-surface">
        ← All tenants
      </Link>
      <div className="mb-stack-lg mt-stack-sm flex items-center gap-stack-md">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">{tenant.displayName}</h1>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            tenant.disabled ? "bg-status-archived-bg text-status-archived-text" : "bg-status-returned-bg text-status-returned-text"
          }`}
        >
          {tenant.disabled ? "disabled" : "active"}
        </span>
      </div>

      <div className="mb-stack-lg grid grid-cols-3 gap-stack-md">
        <Stat label="Slug" value={tenant.slug} />
        <Stat label="Users" value={String(tenant.userCount)} />
        <Stat label="Items" value={String(tenant.itemCount)} />
      </div>

      <section className="flex flex-col gap-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
        <Field label="Display name">
          <input
            value={displayName}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
          />
        </Field>
        <Field label="Custom host (optional)">
          <input
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="lost.acme.com"
            className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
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
        <Field label="Feature flags">
          <div className="flex flex-wrap gap-stack-md">
            {FEATURE_FLAGS.map((f) => (
              <label key={f} className="flex items-center gap-base text-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={Boolean(flags[f])}
                  onChange={(e) => setFlags((prev) => ({ ...prev, [f]: e.target.checked }))}
                />
                {f}
              </label>
            ))}
          </div>
        </Field>

        <div className="flex items-center gap-stack-md">
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
          >
            {busy ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={toggleDisabled}
            disabled={busy}
            className="rounded-full border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95 disabled:opacity-40"
          >
            {tenant.disabled ? "Enable tenant" : "Disable tenant"}
          </button>
          {msg ? <span className="text-sm font-medium text-on-surface-variant">{msg}</span> : null}
        </div>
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">{label}</div>
      <div className="mt-1 truncate font-mono text-sm text-on-surface">{value}</div>
    </div>
  );
}
