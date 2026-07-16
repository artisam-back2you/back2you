"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import MatchCard from "@/components/search/MatchCard";
import ClaimIntentModal from "@/components/search/ClaimIntentModal";
import { validateImageFile } from "@/lib/photo-upload";
import type { ConfidenceBucket, MaskedMatch } from "@/lib/masking";

/**
 * Public search experience (SPEC §8.1, §6; BRAND §1/§5; issue #10).
 *
 * Text + image search wired to the tenant-scoped `/api/search/{text,image}`
 * (#9). Renders ONLY the server-masked matches in a bento grid, with a
 * client-side confidence/category filter, graceful empty / "no confident match"
 * / degraded states, and a Report-Lost CTA. All privacy enforcement is
 * server-side; this component never receives a name/photo to leak.
 */

type SearchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "done"; matches: MaskedMatch[]; degraded: boolean; mode: "text" | "image" };

type FetchResult =
  | { ok: true; matches: MaskedMatch[]; degraded: boolean }
  | { ok: false; message: string };

function withTenant(path: string, slug?: string): string {
  return slug ? `${path}?t=${encodeURIComponent(slug)}` : path;
}

/** Pure text search (no React state) — safe to await before setState in an effect. */
async function fetchText(query: string, slug?: string): Promise<FetchResult> {
  try {
    const res = await fetch(withTenant("/api/search/text", slug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query.trim() }),
    });
    const json = await res.json();
    if (!res.ok) return { ok: false, message: json?.error?.message ?? "Search failed." };
    return {
      ok: true,
      matches: (json.data ?? []) as MaskedMatch[],
      degraded: Boolean(json.meta?.degraded),
    };
  } catch {
    return { ok: false, message: "Search failed. Please try again." };
  }
}

async function fetchImage(file: File, slug?: string): Promise<FetchResult> {
  try {
    const res = await fetch(withTenant("/api/search/image", slug), {
      method: "POST",
      headers: { "content-type": file.type },
      body: file,
    });
    const json = await res.json();
    if (!res.ok) return { ok: false, message: json?.error?.message ?? "Image search failed." };
    return {
      ok: true,
      matches: (json.data ?? []) as MaskedMatch[],
      degraded: Boolean(json.meta?.degraded),
    };
  } catch {
    return { ok: false, message: "Image search failed. Please try again." };
  }
}

function toState(r: FetchResult, mode: "text" | "image"): SearchState {
  return r.ok
    ? { kind: "done", matches: r.matches, degraded: r.degraded, mode }
    : { kind: "error", message: r.message };
}

export default function SearchExperience({
  tenantSlug,
  initialQuery = "",
  autoRun = false,
}: {
  tenantSlug?: string;
  initialQuery?: string;
  autoRun?: boolean;
}) {
  const willAutoRun = autoRun && initialQuery.trim().length > 0;
  const [text, setText] = useState(initialQuery);
  const [state, setState] = useState<SearchState>(
    willAutoRun ? { kind: "loading" } : { kind: "idle" },
  );
  const [claim, setClaim] = useState<MaskedMatch | null>(null);
  const [confidenceFilter, setConfidenceFilter] = useState<"all" | ConfidenceBucket>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const fileInput = useRef<HTMLInputElement>(null);

  const runText = useCallback(
    async (q: string) => {
      if (!q.trim()) return;
      setState({ kind: "loading" });
      setState(toState(await fetchText(q, tenantSlug), "text"));
    },
    [tenantSlug],
  );

  const runImage = useCallback(
    async (file: File) => {
      const err = validateImageFile(file);
      if (err) {
        setState({ kind: "error", message: err });
        return;
      }
      setState({ kind: "loading" });
      setState(toState(await fetchImage(file, tenantSlug), "image"));
    },
    [tenantSlug],
  );

  // Auto-run an initial text query (the /search route seeds this). The fetch is
  // awaited BEFORE any setState, so nothing is set synchronously in the effect.
  useEffect(() => {
    if (!willAutoRun) return;
    let active = true;
    void (async () => {
      const r = await fetchText(initialQuery, tenantSlug);
      if (active) setState(toState(r, "text"));
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const matches = useMemo(
    () => (state.kind === "done" ? state.matches : []),
    [state],
  );
  const categories = useMemo(
    () => Array.from(new Set(matches.map((m) => m.category))).sort(),
    [matches],
  );
  const filtered = useMemo(
    () =>
      matches.filter(
        (m) =>
          (confidenceFilter === "all" || m.confidence === confidenceFilter) &&
          (categoryFilter === "all" || m.category === categoryFilter),
      ),
    [matches, confidenceFilter, categoryFilter],
  );

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) void runImage(file);
  }

  return (
    <div className="flex flex-col gap-gutter">
      {/* ── Search inputs (glass cards) ─────────────────────────── */}
      <div className="grid gap-stack-md md:grid-cols-[1.4fr_1fr]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runText(text);
          }}
          className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/80 p-5 shadow-lg shadow-primary/5 backdrop-blur-md"
        >
          <label className="text-sm font-semibold text-on-surface">
            Describe what you lost
          </label>
          <div className="flex items-center gap-stack-md">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. blue north face backpack"
              className="w-full rounded-full border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={!text.trim() || state.kind === "loading"}
              className="inline-flex shrink-0 items-center gap-base rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden>
                search
              </span>
              Search
            </button>
          </div>
        </form>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          className="flex flex-col items-center justify-center gap-stack-sm rounded-2xl border-2 border-dashed border-outline-variant bg-white/60 p-5 text-center backdrop-blur-md transition-all hover:border-primary"
        >
          <span className="material-symbols-outlined text-3xl text-primary" aria-hidden>
            add_photo_alternate
          </span>
          <p className="text-sm font-semibold text-on-surface">Search by photo</p>
          <p className="text-xs text-on-surface-variant">
            Drop an image here, or{" "}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="font-semibold text-primary hover:underline"
            >
              browse
            </button>
          </p>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void runImage(f);
              if (fileInput.current) fileInput.current.value = "";
            }}
          />
        </div>
      </div>

      {/* ── Results ─────────────────────────────────────────────── */}
      <ResultsRegion
        state={state}
        filtered={filtered}
        totalCount={matches.length}
        categories={categories}
        confidenceFilter={confidenceFilter}
        categoryFilter={categoryFilter}
        onConfidence={setConfidenceFilter}
        onCategory={setCategoryFilter}
        onClaim={setClaim}
        tenantSlug={tenantSlug}
      />

      {claim ? (
        <ClaimIntentModal
          match={claim}
          tenantSlug={tenantSlug}
          onClose={() => setClaim(null)}
        />
      ) : null}
    </div>
  );
}

function ResultsRegion({
  state,
  filtered,
  totalCount,
  categories,
  confidenceFilter,
  categoryFilter,
  onConfidence,
  onCategory,
  onClaim,
  tenantSlug,
}: {
  state: SearchState;
  filtered: MaskedMatch[];
  totalCount: number;
  categories: string[];
  confidenceFilter: "all" | ConfidenceBucket;
  categoryFilter: string;
  onConfidence: (v: "all" | ConfidenceBucket) => void;
  onCategory: (v: string) => void;
  onClaim: (m: MaskedMatch) => void;
  tenantSlug?: string;
}) {
  if (state.kind === "idle") {
    return <ReportLostCta tenantSlug={tenantSlug} intro />;
  }
  if (state.kind === "loading") {
    return (
      <div className="grid gap-gutter [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-72 animate-pulse rounded-2xl border border-outline-variant/50 bg-surface-container-low"
          />
        ))}
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div
        role="alert"
        className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container"
      >
        {state.message}
      </div>
    );
  }

  // done
  if (totalCount === 0) {
    return (
      <div className="flex flex-col items-center gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/70 p-10 text-center backdrop-blur-md">
        <span className="material-symbols-outlined text-5xl text-outline" aria-hidden>
          search_off
        </span>
        <div>
          <p className="text-lg font-semibold text-on-surface">No confident match</p>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            We couldn&apos;t find a confident match right now
            {state.degraded && state.mode === "image"
              ? " (image matching is warming up — try a text search)"
              : ""}
            . New items are logged all the time — report it below and we&apos;ll
            notify you.
          </p>
        </div>
        <ReportLostCta tenantSlug={tenantSlug} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter lg:flex-row">
      {/* Filters sidebar */}
      <aside className="lg:w-56 lg:shrink-0">
        <div className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/70 p-4 backdrop-blur-md">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
              Confidence
            </h2>
            <div className="mt-stack-sm flex flex-col gap-1">
              {(["all", "likely", "possible"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onConfidence(c)}
                  className={`rounded-lg px-3 py-1.5 text-left text-sm capitalize transition-all ${
                    confidenceFilter === c
                      ? "bg-primary text-on-primary"
                      : "text-on-surface-variant hover:bg-surface-container"
                  }`}
                >
                  {c === "all" ? "All matches" : c}
                </button>
              ))}
            </div>
          </div>
          {categories.length > 1 ? (
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
                Category
              </h2>
              <select
                value={categoryFilter}
                onChange={(e) => onCategory(e.target.value)}
                className="mt-stack-sm w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm capitalize text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              >
                <option value="all">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <p className="text-xs text-on-surface-variant">
            {filtered.length} of {totalCount} shown
          </p>
        </div>
      </aside>

      {/* Bento results */}
      <div className="min-w-0 flex-1">
        {filtered.length === 0 ? (
          <p className="rounded-xl border border-outline-variant/60 bg-white/70 p-6 text-sm text-on-surface-variant backdrop-blur-md">
            No matches for this filter.
          </p>
        ) : (
          <div className="grid gap-gutter [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
            {filtered.map((m) => (
              <MatchCard key={m.ref} match={m} onClaim={onClaim} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReportLostCta({ tenantSlug, intro = false }: { tenantSlug?: string; intro?: boolean }) {
  return (
    <Link
      href={withTenant("/report-lost", tenantSlug)}
      className="flex flex-col items-center gap-stack-sm rounded-2xl border-2 border-dashed border-outline-variant p-8 text-center transition-all hover:border-primary hover:bg-white/50"
    >
      <span className="material-symbols-outlined text-3xl text-primary" aria-hidden>
        add_alert
      </span>
      <span className="text-sm font-semibold text-on-surface">
        {intro ? "Lost something? Search above, or report it" : "Report your lost item"}
      </span>
      <span className="text-xs text-on-surface-variant">
        We&apos;ll notify you if a matching item is found.
      </span>
    </Link>
  );
}
