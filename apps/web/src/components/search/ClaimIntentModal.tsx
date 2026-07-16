"use client";

import Link from "next/link";
import { useEffect } from "react";

import {
  CONFIDENCE,
  categoryIcon,
  formatFoundDate,
  headerAccent,
  type MaskedMatch,
} from "@/lib/masking";

/**
 * Masked-detail + claim-intent modal (SPEC §8.1 `/item` masked detail; issue
 * #10). Shows the same masked fields as the card (no reveal) and routes the user
 * into the claim flow via the masked reference. The claim itself is submitted &
 * confirmed in the Claims epic (#11) at `/claim/[reference]`; this component only
 * initiates that intent — it never reveals the item name, exact location, or a
 * photo. Closes on scrim click / Esc (BRAND §5 modal).
 */
export default function ClaimIntentModal({
  match,
  tenantSlug,
  onClose,
}: {
  match: MaskedMatch;
  tenantSlug?: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const confidence = CONFIDENCE[match.confidence];
  const claimHref = `/claim/${encodeURIComponent(match.ref)}${
    tenantSlug ? `?t=${encodeURIComponent(tenantSlug)}` : ""
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Claim this item"
    >
      <div
        className="absolute inset-0 bg-on-surface/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div className="relative flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-2xl">
        <div
          className={`relative flex h-32 items-center justify-center bg-gradient-to-br ${headerAccent(
            match.category,
          )}`}
        >
          <span
            className="material-symbols-outlined text-5xl text-on-surface/25 blur-[2px]"
            aria-hidden
          >
            {categoryIcon(match.category)}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-2 top-2 rounded-full bg-surface/80 p-1.5 text-on-surface-variant transition-all hover:bg-surface active:scale-95"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden>
              close
            </span>
          </button>
          <span
            className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${confidence.chip}`}
          >
            {confidence.label}
          </span>
        </div>

        <div className="flex flex-col gap-stack-md p-5">
          <h2 className="text-lg font-bold capitalize text-on-surface">
            {match.category}
          </h2>
          <dl className="grid grid-cols-2 gap-stack-md text-sm">
            <Field icon="location_on" label="Area" value={match.area ?? "Not specified"} />
            <Field icon="event" label="Found" value={formatFoundDate(match.foundAt)} />
            <Field icon="tag" label="Reference" value={match.ref} mono />
            <Field icon="verified" label="Confidence" value={confidence.label} />
          </dl>

          <p className="rounded-xl bg-surface-container-low p-3 text-xs text-on-surface-variant">
            <span className="material-symbols-outlined align-middle text-[16px] text-primary" aria-hidden>
              lock
            </span>{" "}
            For privacy, the photo and full details stay hidden until staff verify
            your claim in person. Start a claim to get your reference and
            collection instructions.
          </p>

          <div className="flex items-center justify-end gap-stack-md">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95"
            >
              Keep looking
            </button>
            <Link
              href={claimHref}
              className="inline-flex items-center gap-base rounded-full bg-primary px-5 py-2 text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all hover:bg-primary-container active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden>
                assignment_turned_in
              </span>
              Start a claim
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  icon,
  label,
  value,
  mono = false,
}: {
  icon: string;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-base">
      <span className="material-symbols-outlined mt-0.5 text-[18px] text-primary" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
          {label}
        </dt>
        <dd className={`truncate text-on-surface ${mono ? "font-mono text-xs" : ""}`}>
          {value}
        </dd>
      </div>
    </div>
  );
}
