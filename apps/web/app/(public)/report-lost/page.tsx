import type { Metadata } from "next";
import Link from "next/link";

import ReportLostForm from "@/components/report-lost/ReportLostForm";

/**
 * Report-lost entry (SPEC §8.1; issues #10, #46). Points people at live search
 * first (the immediate way to find an item), then lets them register the lost
 * item with a contact to be PROACTIVELY notified when a matching found item is
 * logged (the `ReportLostForm` → `POST /api/report-lost`, matched via #9's
 * embeddings + #13's notifications).
 */
export const metadata: Metadata = {
  title: "Report a lost item",
  description: "How to find a lost item and get notified.",
};

const STEPS = [
  { icon: "search", title: "Search first", body: "Describe your item or upload a photo — matches often already exist in the found-items inventory." },
  { icon: "waving_hand", title: "Claim a match", body: "Found it? Start a claim to get a reference and in-person collection instructions." },
  { icon: "notifications_active", title: "Get notified", body: "Register your item below with a contact — we'll alert you if a matching found item is logged." },
];

export default async function ReportLostPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const home = t ? `/?t=${encodeURIComponent(t)}` : "/";

  return (
    <main className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="mx-auto flex max-w-2xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop md:py-12">
        <Link
          href={home}
          className="inline-flex items-center gap-base text-sm font-semibold text-primary hover:underline"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            arrow_back
          </span>
          Back to search
        </Link>

        <header className="flex flex-col gap-stack-md">
          <h1 className="text-3xl font-bold tracking-tight text-on-surface">
            Report a lost item
          </h1>
          <p className="text-sm text-on-surface-variant md:text-base">
            The fastest way to recover something is to search the found-items
            inventory right now.
          </p>
        </header>

        <ol className="flex flex-col gap-stack-md">
          {STEPS.map((s, i) => (
            <li
              key={s.title}
              className="flex items-start gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/70 p-4 backdrop-blur-md"
            >
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"
                aria-hidden
              >
                <span className="material-symbols-outlined">{s.icon}</span>
              </span>
              <div>
                <h2 className="text-sm font-semibold text-on-surface">
                  {i + 1}. {s.title}
                </h2>
                <p className="mt-stack-sm text-sm text-on-surface-variant">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <ReportLostForm tenantSlug={t} />

        <Link
          href={home}
          className="inline-flex w-fit items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            search
          </span>
          Search found items
        </Link>
      </div>
    </main>
  );
}
