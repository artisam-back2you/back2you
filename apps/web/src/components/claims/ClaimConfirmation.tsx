"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import ClaimStatusPill from "@/components/claims/ClaimStatusPill";
import type { ClaimStatusValue } from "@/lib/claim-status";

/** Local display helpers (kept independent of the search UI epic). */
const CATEGORY_ICONS: Record<string, string> = {
  bag: "backpack",
  backpack: "backpack",
  wallet: "wallet",
  phone: "smartphone",
  electronics: "devices",
  keys: "key",
  jewelry: "diamond",
  umbrella: "umbrella",
  documents: "description",
};
function categoryIcon(category: string): string {
  return CATEGORY_ICONS[category.trim().toLowerCase()] ?? "inventory_2";
}
function formatFoundDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en", { year: "numeric", month: "long", day: "numeric" }).format(d);
}

const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 w-full items-center justify-center rounded-2xl border border-outline-variant bg-surface-container-low text-sm text-on-surface-variant">
      Loading map…
    </div>
  ),
});

/**
 * Claim confirmation + collection instructions (SPEC §8.1; issue #11). Fetched by
 * reference code (the claimant's handle). Shows status, what was found, WHERE to
 * collect (name + map + office hours) and what to bring — but never the finder's
 * identity. Contact is brokered by the platform.
 */

interface Confirmation {
  referenceCode: string;
  status: ClaimStatusValue;
  category: string;
  foundAt: string;
  createdAt: string;
  expiresAt: string;
  claimantFirstName: string | null;
  location:
    | {
        name: string;
        building: string | null;
        room: string | null;
        latitude: number | null;
        longitude: number | null;
      }
    | null;
  officeHours: string;
}

type State =
  | { kind: "loading" }
  | { kind: "notfound" }
  | { kind: "error"; message: string }
  | { kind: "ok"; data: Confirmation };

async function fetchConfirmation(code: string, slug?: string): Promise<State> {
  try {
    const res = await fetch(
      `/api/claims/reference/${encodeURIComponent(code)}${slug ? `?t=${encodeURIComponent(slug)}` : ""}`,
      { cache: "no-store" },
    );
    if (res.status === 404) return { kind: "notfound" };
    const json = await res.json();
    if (!res.ok) return { kind: "error", message: json?.error?.message ?? "Could not load your claim." };
    return { kind: "ok", data: json.data as Confirmation };
  } catch {
    return { kind: "error", message: "Could not load your claim." };
  }
}

const STATUS_MESSAGE: Record<ClaimStatusValue, string> = {
  INITIATED: "Your claim is in. Staff will review it shortly.",
  VERIFIED: "Your claim has been verified — approval is next.",
  APPROVED: "Approved! You can collect your item during office hours.",
  REJECTED: "This claim wasn't approved. Contact the office if you think this is a mistake.",
  COLLECTED: "This item has been collected. Thanks!",
  EXPIRED: "This claim expired. If you still need the item, start a new search.",
};

export default function ClaimConfirmation({
  reference,
  tenantSlug,
}: {
  reference: string;
  tenantSlug?: string;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    setState(await fetchConfirmation(reference, tenantSlug));
  }, [reference, tenantSlug]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const s = await fetchConfirmation(reference, tenantSlug);
      if (active) setState(s);
    })();
    return () => {
      active = false;
    };
  }, [reference, tenantSlug]);

  const home = tenantSlug ? `/?t=${encodeURIComponent(tenantSlug)}` : "/";

  if (state.kind === "loading") {
    return <p className="text-sm text-on-surface-variant">Loading your claim…</p>;
  }
  if (state.kind === "notfound") {
    return (
      <div className="flex flex-col items-center gap-stack-md py-16 text-center">
        <span className="material-symbols-outlined text-5xl text-outline" aria-hidden>
          search_off
        </span>
        <h1 className="text-lg font-semibold text-on-surface">Claim not found</h1>
        <p className="text-sm text-on-surface-variant">
          Double-check your reference code.
        </p>
        <Link href={home} className="rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary">
          Back to search
        </Link>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div role="alert" className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container">
        {state.message}{" "}
        <button type="button" onClick={() => void load()} className="font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  const c = state.data;
  const loc = c.location;
  const hasPin = loc?.latitude != null && loc?.longitude != null;

  return (
    <>
      <header className="flex flex-col items-center gap-stack-md text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container" aria-hidden>
          <span className="material-symbols-outlined text-3xl">check_circle</span>
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">
          {c.claimantFirstName ? `Thanks, ${c.claimantFirstName}!` : "Claim received"}
        </h1>
        <ClaimStatusPill status={c.status} />
        <p className="max-w-md text-sm text-on-surface-variant">{STATUS_MESSAGE[c.status]}</p>
      </header>

      <div className="flex items-center justify-between rounded-2xl border border-outline-variant/60 bg-white/80 p-4 backdrop-blur-md">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
            Your reference
          </p>
          <p className="font-mono text-lg font-bold text-on-surface">{c.referenceCode}</p>
        </div>
        <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden>
          <span className="material-symbols-outlined">{categoryIcon(c.category)}</span>
        </span>
      </div>

      <section className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/80 p-5 backdrop-blur-md">
        <h2 className="text-sm font-bold text-on-surface">Collection instructions</h2>
        <Row icon="category" label="Item" value={<span className="capitalize">{c.category}</span>} />
        <Row icon="event" label="Found" value={formatFoundDate(c.foundAt)} />
        <Row
          icon="place"
          label="Where to collect"
          value={loc ? [loc.name, loc.building, loc.room].filter(Boolean).join(" · ") : "Ask at the front desk"}
        />
        <Row icon="schedule" label="Office hours" value={c.officeHours} />
        <Row icon="badge" label="Bring" value="A photo ID that matches your claim." />

        {hasPin ? (
          <div className="flex flex-col gap-stack-sm">
            <MapView
              markers={[{ id: "loc", name: loc!.name, latitude: loc!.latitude as number, longitude: loc!.longitude as number }]}
              selectedId="loc"
              center={{ latitude: loc!.latitude as number, longitude: loc!.longitude as number }}
              className="h-56"
              ariaLabel="Collection location map"
            />
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${loc!.latitude},${loc!.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-base text-sm font-semibold text-primary hover:underline"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden>
                open_in_new
              </span>
              Open in Maps
            </a>
          </div>
        ) : null}
      </section>

      <p className="text-center text-xs text-on-surface-variant">
        We&apos;ll contact you at the details you provided. Keep your reference
        code handy — no one else can see it.
      </p>
    </>
  );
}

function Row({ icon, label, value }: { icon: string; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-stack-md text-sm">
      <span className="material-symbols-outlined mt-0.5 text-[20px] text-primary" aria-hidden>
        {icon}
      </span>
      <div>
        <dt className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">{label}</dt>
        <dd className="text-on-surface">{value}</dd>
      </div>
    </div>
  );
}
