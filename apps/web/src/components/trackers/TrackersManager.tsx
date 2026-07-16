"use client";

import { useCallback, useEffect, useState } from "react";

import { isTrackerCode, type TrackerStatusValue } from "@/lib/tracker-status";

/**
 * Tracker management (issue #12). Client-driven through the RBAC-gated
 * `/api/trackers` surface (authorization + tenant isolation live server-side):
 *   - everyone: register a tag by code, manage their OWN tags (report-lost / found);
 *   - Staff: the tenant grid + link a found tracker to an item;
 *   - Admin: issue a batch of codes (with printable QR).
 */

interface TrackerView {
  id: string;
  code: string;
  status: TrackerStatusValue;
  itemLabel: string | null;
  ownerId: string | null;
  linkedItemId: string | null;
}

const STATUS_TONE: Record<TrackerStatusValue, string> = {
  UNREGISTERED: "bg-surface-container text-on-surface-variant",
  ACTIVE: "bg-status-available-bg text-status-available-text",
  REPORTED_LOST: "bg-status-pending-bg text-status-pending-text",
  RECOVERED: "bg-status-returned-bg text-status-returned-text",
  DISABLED: "bg-status-archived-bg text-status-archived-text",
};

async function api(path: string, body?: unknown): Promise<{ ok: boolean; message?: string }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } | null };
  return { ok: res.ok && !json.error, message: json.error?.message };
}

async function fetchList(path: string): Promise<TrackerView[]> {
  const res = await fetch(path, { cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as { data?: TrackerView[] };
  return json.data ?? [];
}

export default function TrackersManager({ isStaff, isAdmin }: { isStaff: boolean; isAdmin: boolean }) {
  const [mine, setMine] = useState<TrackerView[]>([]);
  const [tenant, setTenant] = useState<TrackerView[]>([]);

  // Reload both lists (from an event handler / after an action — never in-effect).
  const refresh = useCallback(async () => {
    setMine(await fetchList("/api/trackers/mine"));
    if (isStaff) setTenant(await fetchList("/api/trackers"));
  }, [isStaff]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [m, t] = await Promise.all([
        fetchList("/api/trackers/mine"),
        isStaff ? fetchList("/api/trackers") : Promise.resolve<TrackerView[]>([]),
      ]);
      if (!active) return;
      setMine(m);
      setTenant(t);
    })();
    return () => {
      active = false;
    };
  }, [isStaff]);

  return (
    <div className="mx-auto max-w-5xl px-container-mobile py-stack-lg md:px-container-desktop">
      <header className="mb-stack-lg">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">Trackers</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          QR ownership tags. Register your own, report them lost, and — for staff — link a found tag to an item.
        </p>
      </header>

      <div className="flex flex-col gap-stack-lg">
        <RegisterCard onDone={refresh} />
        {isAdmin ? <IssueBatchCard /> : null}
        <MyTrackers rows={mine} onAction={refresh} />
        {isStaff ? <TenantTrackers rows={tenant} onAction={refresh} /> : null}
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
      <h2 className="mb-stack-md text-sm font-bold uppercase tracking-wide text-on-surface-variant">{title}</h2>
      {children}
    </section>
  );
}

function StatusPill({ status }: { status: TrackerStatusValue }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[status]}`}>
      {status.replace("_", " ")}
    </span>
  );
}

function RegisterCard({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const norm = code.trim().toUpperCase();

  async function submit() {
    setMsg(null);
    const r = await api(`/api/trackers/${norm}/register`, {});
    setMsg(r.ok ? "Registered ✓" : (r.message ?? "Failed"));
    if (r.ok) {
      setCode("");
      onDone();
    }
  }

  return (
    <Card title="Register a tag by code">
      <div className="flex flex-wrap items-center gap-stack-md">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="B2Y-XXXX-XX"
          className="w-44 rounded-lg border border-outline-variant bg-surface px-3 py-2 font-mono text-sm uppercase text-on-surface outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!isTrackerCode(norm)}
          className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
        >
          Register
        </button>
        {msg ? <span className="text-sm font-medium text-on-surface-variant">{msg}</span> : null}
      </div>
    </Card>
  );
}

function IssueBatchCard() {
  const [qty, setQty] = useState(10);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function issue() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/trackers/batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quantity: qty }),
      });
      const json = (await res.json()) as { data?: { codes: string[] }; error?: { message?: string } };
      if (!res.ok || json.error) {
        setMsg(json.error?.message ?? "Failed to issue batch.");
        return;
      }
      setCodes(json.data?.codes ?? []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Issue a batch (Admin)">
      <div className="flex flex-wrap items-center gap-stack-md">
        <input
          type="number"
          min={1}
          max={500}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
          className="w-24 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={issue}
          disabled={busy}
          className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
        >
          {busy ? "Issuing…" : "Issue codes"}
        </button>
        {msg ? <span className="text-sm font-medium text-error">{msg}</span> : null}
      </div>
      {codes.length > 0 ? (
        <div className="mt-stack-md grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-stack-md">
          {codes.map((c) => (
            <a
              key={c}
              href={`/api/trackers/${c}/qr`}
              target="_blank"
              rel="noreferrer"
              className="flex flex-col items-center gap-1 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-center transition-all hover:bg-surface-container"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/trackers/${c}/qr`} alt={`QR for ${c}`} className="size-24" />
              <span className="font-mono text-[11px] text-on-surface-variant">{c}</span>
            </a>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function MyTrackers({ rows, onAction }: { rows: TrackerView[]; onAction: () => void }) {
  return (
    <Card title="My tags">
      {rows.length === 0 ? (
        <p className="text-sm text-on-surface-variant">You haven’t registered any tags yet.</p>
      ) : (
        <ul className="flex flex-col gap-stack-sm">
          {rows.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center gap-stack-md rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5"
            >
              <span className="font-mono text-xs font-semibold text-on-surface">{t.code}</span>
              <StatusPill status={t.status} />
              {t.itemLabel ? <span className="text-xs text-on-surface-variant">{t.itemLabel}</span> : null}
              <div className="ml-auto flex gap-base">
                {t.status === "ACTIVE" ? (
                  <ActionButton
                    label="Report lost"
                    onClick={async () => {
                      await api(`/api/trackers/${t.code}/report-lost`);
                      onAction();
                    }}
                  />
                ) : null}
                {t.status === "REPORTED_LOST" ? (
                  <ActionButton
                    label="Mark found"
                    onClick={async () => {
                      await api(`/api/trackers/${t.code}/found`);
                      onAction();
                    }}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function TenantTrackers({ rows, onAction }: { rows: TrackerView[]; onAction: () => void }) {
  return (
    <Card title="Tenant trackers (Staff)">
      {rows.length === 0 ? (
        <p className="text-sm text-on-surface-variant">No trackers issued yet.</p>
      ) : (
        <ul className="flex flex-col gap-stack-sm">
          {rows.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center gap-stack-md rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5"
            >
              <span className="font-mono text-xs font-semibold text-on-surface">{t.code}</span>
              <StatusPill status={t.status} />
              <span className="text-[11px] text-on-surface-variant">
                {t.ownerId ? "registered" : "unregistered"}
                {t.linkedItemId ? " · linked" : ""}
              </span>
              <LinkForm code={t.code} onDone={onAction} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LinkForm({ code, onDone }: { code: string; onDone: () => void }) {
  const [itemId, setItemId] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="ml-auto flex items-center gap-base">
      <input
        value={itemId}
        onChange={(e) => setItemId(e.target.value)}
        placeholder="item id"
        className="w-28 rounded-lg border border-outline-variant bg-surface px-2 py-1 text-xs text-on-surface outline-none focus:border-primary"
      />
      <ActionButton
        label="Link"
        onClick={async () => {
          const r = await api(`/api/trackers/${code}/link`, { itemId: itemId.trim() });
          setMsg(r.ok ? "linked" : (r.message ?? "failed"));
          if (r.ok) onDone();
        }}
      />
      {msg ? <span className="text-[11px] text-on-surface-variant">{msg}</span> : null}
    </div>
  );
}

function ActionButton({ label, onClick }: { label: string; onClick: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onClick();
        } finally {
          setBusy(false);
        }
      }}
      className="rounded-full border border-outline-variant px-3 py-1 text-xs font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95 disabled:opacity-40"
    >
      {label}
    </button>
  );
}
