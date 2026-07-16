import type { Metadata } from "next";

import SearchExperience from "@/components/search/SearchExperience";

/**
 * Public search hub (SPEC §8.1, BRAND §1/§5; issue #10). Glass-card hero over a
 * soft gradient, text + image search, masked bento results, and a Report-Lost
 * CTA. The tenant is resolved server-side by the search API (host / `?t=slug`);
 * we thread an explicit `?t` through for non-host-based (dev / preview) access.
 */
export const metadata: Metadata = {
  title: "Find your lost item",
  description: "Search found items by description or photo.",
};

export default async function SearchHubPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;

  return (
    <main className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-stack-lg px-container-mobile py-gutter md:px-container-desktop md:py-12">
        <header className="flex flex-col items-center gap-stack-md text-center">
          <span className="inline-flex items-center gap-base rounded-full bg-white/70 px-4 py-1.5 text-xs font-semibold text-primary shadow-sm backdrop-blur-md">
            <span className="material-symbols-outlined text-[16px]" aria-hidden>
              volunteer_activism
            </span>
            Lost &amp; Found
          </span>
          <h1 className="max-w-2xl text-3xl font-bold tracking-tight text-on-surface md:text-4xl">
            Lost something? Let&apos;s help you find it.
          </h1>
          <p className="max-w-xl text-sm text-on-surface-variant md:text-base">
            Search found items by description or photo. For everyone&apos;s
            privacy, matches are shown masked — you confirm the details in person.
          </p>
        </header>

        <SearchExperience tenantSlug={t} />
      </div>
    </main>
  );
}
