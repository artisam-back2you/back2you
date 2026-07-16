import type { Metadata } from "next";

import { adminSystemInfo } from "@/server/dal/admin/system";

/**
 * `/admin/system` (SPEC §8.3, §10.6) — SuperAdmin global system view: embedding
 * model config, integration status, and platform rollup counts. No secrets are
 * surfaced (the DAL reads only non-sensitive `env` fields + booleans).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "System" };

export default async function AdminSystemPage() {
  const info = await adminSystemInfo();
  return (
    <div className="mx-auto max-w-3xl px-container-mobile py-stack-lg md:px-container-desktop">
      <h1 className="mb-stack-lg text-2xl font-bold tracking-tight text-on-surface">System</h1>

      <div className="grid grid-cols-2 gap-stack-md sm:grid-cols-4">
        <Stat label="Tenants" value={String(info.totals.tenants)} />
        <Stat label="Active" value={String(info.totals.activeTenants)} />
        <Stat label="Users" value={String(info.totals.users)} />
        <Stat label="Items" value={String(info.totals.items)} />
      </div>

      <section className="mt-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-stack-md text-sm font-bold uppercase tracking-wide text-on-surface-variant">Matching</h2>
        <Row label="Embedding model" value={info.embedding.model} />
        <Row label="Vector dimension" value={String(info.embedding.dimension)} />
        <Row label="Voyage key" value={info.embedding.configured ? "configured" : "not set"} ok={info.embedding.configured} />
      </section>

      <section className="mt-stack-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-stack-md text-sm font-bold uppercase tracking-wide text-on-surface-variant">Integrations</h2>
        <Row label="Map tiles" value={info.integrations.maps ? "configured" : "not set"} ok={info.integrations.maps} />
        <Row label="Email (SMTP)" value={info.integrations.email ? "configured" : "not set"} ok={info.integrations.email} />
        <Row label="Meta (bot)" value={info.integrations.meta ? "configured" : "not set"} ok={info.integrations.meta} />
      </section>

      <p className="mt-stack-md text-xs text-on-surface-variant">
        Environment: <span className="font-mono">{info.environment}</span> · {info.time}
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">{label}</div>
      <div className="mt-1 text-2xl font-bold text-on-surface">{value}</div>
    </div>
  );
}

function Row({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between border-t border-outline-variant py-2 text-sm first:border-t-0">
      <span className="text-on-surface-variant">{label}</span>
      <span className={`font-medium ${ok === false ? "text-on-surface-variant" : "text-on-surface"}`}>{value}</span>
    </div>
  );
}
