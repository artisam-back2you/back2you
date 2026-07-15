import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Design tokens",
  description: "Scaffold proof page — verifies MD3 tokens, Inter, and icons.",
};

/**
 * Scaffold proof page (issue #1).
 *
 * Its only job is to make the foundation visible: it renders with the
 * self-hosted Inter font, uses the MD3 `primary` / `on-primary` tokens, shows a
 * Material Symbols glyph, and exercises the small-radius + spacing tokens. Real
 * public surfaces (search hub, results, claim) land in later issues per SPEC §8.
 */
export default function TokensProofPage() {
  const swatches: { name: string; className: string; text: string }[] = [
    { name: "primary", className: "bg-primary", text: "text-on-primary" },
    {
      name: "secondary",
      className: "bg-secondary",
      text: "text-on-secondary",
    },
    { name: "tertiary", className: "bg-tertiary", text: "text-on-tertiary" },
    { name: "error", className: "bg-error", text: "text-on-error" },
    {
      name: "surface-variant",
      className: "bg-surface-variant",
      text: "text-on-surface-variant",
    },
  ];

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex items-center gap-stack-md rounded-2xl bg-primary px-container-desktop py-gutter text-on-primary shadow-lg shadow-primary/20">
        <span className="material-symbols-outlined text-[2.5rem]" aria-hidden>
          inventory_2
        </span>
        <div>
          <h1 className="text-[2rem] font-bold leading-none tracking-tight">
            Back2You
          </h1>
          <p className="mt-stack-sm text-sm font-medium opacity-90">
            Scaffold online — MD3 tokens, Inter &amp; Material Symbols wired.
          </p>
        </div>
      </header>

      <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter">
        <h2 className="flex items-center gap-base text-xl font-semibold text-on-surface">
          <span className="material-symbols-outlined text-primary" aria-hidden>
            check_circle
          </span>
          Foundation checks
        </h2>
        <ul className="mt-stack-md space-y-stack-sm text-sm text-on-surface-variant">
          <li>
            Typography: this text renders in{" "}
            <span className="font-semibold text-on-surface">Inter</span>{" "}
            (self-hosted via <code className="font-mono">next/font</code>).
          </li>
          <li>
            Reference code sample:{" "}
            <span className="font-mono text-on-surface">B2Y-9981-XP</span>.
          </li>
          <li>Radii are deliberately small (cards 8px, features 12px).</li>
        </ul>
      </section>

      <section aria-label="Color token swatches">
        <div className="grid grid-cols-2 gap-stack-md sm:grid-cols-3">
          {swatches.map((s) => (
            <div
              key={s.name}
              className={`${s.className} ${s.text} flex h-24 flex-col justify-end rounded-xl p-stack-md`}
            >
              <span className="text-xs font-semibold uppercase tracking-wide">
                {s.name}
              </span>
            </div>
          ))}
        </div>
      </section>

      <button
        type="button"
        className="inline-flex w-fit items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold uppercase tracking-wide text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
      >
        <span className="material-symbols-outlined text-base" aria-hidden>
          search
        </span>
        Primary action
      </button>
    </main>
  );
}
