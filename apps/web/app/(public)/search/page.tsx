import type { Metadata } from "next";
import Link from "next/link";

import SearchExperience from "@/components/search/SearchExperience";

/**
 * Public search RESULTS route (SPEC §8.1; issue #10). A shareable URL: `?q=` (and
 * optional `?t=` tenant) seeds and auto-runs a text search, rendering the same
 * masked bento + filters as the hub.
 */
export const metadata: Metadata = {
  title: "Search results",
  description: "Masked matches for your search.",
};

export default async function SearchResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; t?: string }>;
}) {
  const { q, t } = await searchParams;

  return (
    <main className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
        <header className="flex flex-wrap items-center justify-between gap-stack-md">
          <div>
            <Link
              href={t ? `/?t=${encodeURIComponent(t)}` : "/"}
              className="inline-flex items-center gap-base text-sm font-semibold text-primary hover:underline"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden>
                arrow_back
              </span>
              New search
            </Link>
            <h1 className="mt-stack-sm text-2xl font-bold tracking-tight text-on-surface">
              {q ? `Results for "${q}"` : "Search"}
            </h1>
          </div>
        </header>

        <SearchExperience tenantSlug={t} initialQuery={q ?? ""} autoRun />
      </div>
    </main>
  );
}
