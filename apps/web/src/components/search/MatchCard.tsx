"use client";

import {
  CONFIDENCE,
  categoryIcon,
  formatFoundDate,
  headerAccent,
  type MaskedMatch,
} from "@/lib/masking";

/**
 * Public masked-match card (SPEC §6 privacy rule, BRAND §1/§5; issue #10).
 *
 * Renders ONLY the server-masked fields (confidence / category / area / found
 * date / masked ref). A Default user's match carries NO photo — so the header is
 * a deliberately blurred category placeholder, not a found-item image (the brand
 * privacy promise: never render an unblurred found-item photo to a non-staff
 * user; here we render no photo at all). The blur is reinforcement — the data is
 * already masked server-side.
 */
export default function MatchCard({
  match,
  onClaim,
}: {
  match: MaskedMatch;
  onClaim: (match: MaskedMatch) => void;
}) {
  const confidence = CONFIDENCE[match.confidence];

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-outline-variant/60 bg-white/80 shadow-lg shadow-primary/5 backdrop-blur-md transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/10">
      {/* Photo-less, blurred category placeholder header (privacy). */}
      <div
        className={`relative flex h-40 items-center justify-center bg-gradient-to-br ${headerAccent(
          match.category,
        )}`}
      >
        <span
          className="material-symbols-outlined text-6xl text-on-surface/25 blur-[2px]"
          aria-hidden
        >
          {categoryIcon(match.category)}
        </span>
        <span
          className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${confidence.chip}`}
        >
          <span className="material-symbols-outlined text-[14px]" aria-hidden>
            {confidence.icon}
          </span>
          {confidence.label}
        </span>
        <span className="absolute right-3 top-3 rounded-full bg-inverse-surface/70 px-2 py-1 font-mono text-[10px] font-semibold text-inverse-on-surface">
          {match.ref}
        </span>
        <span className="absolute bottom-2 right-3 text-[10px] font-medium uppercase tracking-wide text-on-surface/40">
          Photo hidden until verified
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-stack-md p-4">
        <h3 className="text-base font-bold capitalize tracking-tight text-on-surface">
          {match.category}
        </h3>
        <dl className="flex flex-col gap-stack-sm text-sm text-on-surface-variant">
          <div className="flex items-center gap-base">
            <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden>
              location_on
            </span>
            <dt className="sr-only">Area</dt>
            <dd>{match.area ?? "Area not specified"}</dd>
          </div>
          <div className="flex items-center gap-base">
            <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden>
              event
            </span>
            <dt className="sr-only">Date found</dt>
            <dd>Found {formatFoundDate(match.foundAt)}</dd>
          </div>
        </dl>

        <button
          type="button"
          onClick={() => onClaim(match)}
          className="mt-auto inline-flex items-center justify-center gap-base rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all hover:bg-primary-container active:scale-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            waving_hand
          </span>
          This is mine
        </button>
      </div>
    </article>
  );
}
