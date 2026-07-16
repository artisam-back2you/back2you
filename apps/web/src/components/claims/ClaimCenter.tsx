"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import ClaimStatusPill from "@/components/claims/ClaimStatusPill";
import {
  CLAIM_ACTIONS,
  CLAIM_STATUS_LABELS,
  allowedClaimTransitions,
  type ClaimAction,
  type ClaimStatusValue,
} from "@/lib/claim-status";

/**
 * Staff Claim Center (SPEC §8.2 `/claims`; issue #11). Queue of claims with the
 * legal next actions (verify → approve → reject → collect) enforced server-side.
 * Staff see the claimant contact (they broker the return). All data flows through
 * the tenant-scoped, `claim:process`-gated API.
 */

interface Claim {
  id: string;
  referenceCode: string;
  status: ClaimStatusValue;
  createdAt: string;
  expiresAt: string;
  itemName: string;
  itemCategory: string;
  claimantName: string;
  claimantContact: string | null;
}

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Reverse map: target status → staff action verb.
const ACTION_FOR_STATUS = Object.fromEntries(
  Object.entries(CLAIM_ACTIONS).map(([action, status]) => [status, action]),
) as Record<ClaimStatusValue, ClaimAction | undefined>;

const FILTERS: Array<"OPEN" | "all" | ClaimStatusValue> = [
  "OPEN",
  "all",
  "INITIATED",
  "VERIFIED",
  "APPROVED",
  "COLLECTED",
  "REJECTED",
  "EXPIRED",
];

async function fetchClaims(status?: ClaimStatusValue): Promise<
  { ok: true; claims: Claim[] } | { ok: false; message: string }
> {
  try {
    const res = await fetch(`/api/claims${status ? `?status=${status}` : ""}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) return { ok: false, message: json?.error?.message ?? "Failed to load claims." };
    return { ok: true, claims: (json.data ?? []) as Claim[] };
  } catch {
    return { ok: false, message: "Failed to load claims." };
  }
}

export default function ClaimCenter() {
  const [filter, setFilter] = useState<"OPEN" | "all" | ClaimStatusValue>("OPEN");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // "OPEN" and "all" fetch everything; a specific status filters server-side.
  const serverStatus = filter === "OPEN" || filter === "all" ? undefined : filter;

  const refresh = useCallback(async () => {
    const r = await fetchClaims(serverStatus);
    if (r.ok) {
      setClaims(r.claims);
      setError(null);
    } else {
      setError(r.message);
      setClaims([]);
    }
    setLoading(false);
  }, [serverStatus]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await fetchClaims(serverStatus);
      if (!active) return;
      if (r.ok) {
        setClaims(r.claims);
        setError(null);
      } else {
        setError(r.message);
        setClaims([]);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [serverStatus]);

  const visible = useMemo(
    () =>
      filter === "OPEN"
        ? claims.filter((c) => c.status === "INITIATED" || c.status === "VERIFIED" || c.status === "APPROVED")
        : claims,
    [claims, filter],
  );

  async function act(claim: Claim, action: ClaimAction) {
    if (action === "reject" && typeof window !== "undefined") {
      // brief reason capture (optional)
    }
    const notes =
      action === "reject" && typeof window !== "undefined"
        ? window.prompt("Reason for rejecting (optional):") ?? undefined
        : undefined;
    setBusyId(claim.id);
    setError(null);
    try {
      const res = await fetch(`/api/claims/${claim.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...(notes ? { notes } : {}) }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error?.message ?? "Could not update the claim.");
        return;
      }
      await refresh();
    } catch {
      setError("Could not update the claim.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header>
        <h1 className="flex items-center gap-base text-2xl font-bold tracking-tight text-on-surface">
          <span className="material-symbols-outlined text-primary" aria-hidden>
            assignment_turned_in
          </span>
          Claim Center
        </h1>
        <p className="mt-stack-sm text-sm text-on-surface-variant">
          Verify, approve, and complete claims. Contact the claimant to arrange collection.
        </p>
      </header>

      <div className="flex flex-wrap gap-stack-sm">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-all ${
              filter === f ? "bg-primary text-on-primary" : "border border-outline-variant text-on-surface-variant hover:bg-surface-container"
            }`}
          >
            {f === "OPEN" ? "Open queue" : f === "all" ? "All" : CLAIM_STATUS_LABELS[f]}
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container">
          {error}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
        {loading ? (
          <p className="p-8 text-center text-sm text-on-surface-variant">Loading…</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-stack-md p-12 text-center">
            <span className="material-symbols-outlined text-4xl text-outline" aria-hidden>
              inbox
            </span>
            <p className="text-sm text-on-surface-variant">No claims in this view.</p>
          </div>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {visible.map((claim) => {
              const actions = allowedClaimTransitions(claim.status)
                .map((target) => ACTION_FOR_STATUS[target])
                .filter((a): a is ClaimAction => Boolean(a));
              return (
                <li key={claim.id} className="flex flex-wrap items-center gap-stack-md p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-stack-md">
                      <span className="font-semibold capitalize text-on-surface">{claim.itemName}</span>
                      <ClaimStatusPill status={claim.status} />
                    </div>
                    <div className="mt-stack-sm flex flex-wrap gap-x-gutter gap-y-1 text-xs text-on-surface-variant">
                      <span className="font-mono">{claim.referenceCode}</span>
                      <span>{claim.itemCategory}</span>
                      <span>
                        <span className="material-symbols-outlined align-middle text-[14px]" aria-hidden>person</span>{" "}
                        {claim.claimantName}
                        {claim.claimantContact ? ` · ${claim.claimantContact}` : ""}
                      </span>
                      <span>{dateFmt.format(new Date(claim.createdAt))}</span>
                    </div>
                  </div>
                  {actions.length > 0 ? (
                    <div className="flex flex-wrap gap-stack-sm">
                      {actions.map((action) => (
                        <button
                          key={action}
                          type="button"
                          disabled={busyId === claim.id}
                          onClick={() => act(claim, action)}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-all active:scale-95 disabled:opacity-50 ${
                            action === "reject"
                              ? "border border-error/40 text-error hover:bg-error-container"
                              : "bg-primary text-on-primary hover:bg-primary-container"
                          }`}
                        >
                          {action}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
