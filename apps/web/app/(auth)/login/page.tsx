import type { Metadata } from "next";

import { LoginForm } from "./login-form";

/**
 * /login (SPEC §8.4). BRAND glass-card auth surface: a translucent, blurred card
 * floating over the branded background. Rate-limited + argon2-verified entirely
 * server-side via the shared `loginAction`.
 */
export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Back2You.",
};

// Next 16: searchParams is async.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const nextRaw = params.next;
  const next =
    typeof nextRaw === "string" && nextRaw.startsWith("/") ? nextRaw : "/dashboard";
  const tRaw = params.t;
  const tenantSlug = typeof tRaw === "string" && tRaw ? tRaw : null;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-container-mobile py-gutter md:px-container-desktop">
      {/* Branded backdrop wash. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary-container via-surface to-surface-dim opacity-70"
      />

      <div className="relative w-full max-w-md">
        <div
          className="rounded-2xl border border-outline-variant/50 bg-surface-container-lowest/80 p-gutter shadow-xl backdrop-blur-md md:p-container-desktop"
          style={{ backdropFilter: "blur(10px)" }}
        >
          <header className="mb-stack-lg flex flex-col items-center gap-stack-md text-center">
            <span
              className="flex size-14 items-center justify-center rounded-2xl bg-primary text-on-primary shadow-lg shadow-primary/20"
              aria-hidden
            >
              <span className="material-symbols-outlined text-[2rem]">
                inventory_2
              </span>
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-on-surface">
                Welcome back
              </h1>
              <p className="mt-stack-sm text-sm text-on-surface-variant">
                Sign in to your Back2You account
              </p>
            </div>
          </header>

          <LoginForm next={next} tenantSlug={tenantSlug} />
        </div>
      </div>
    </main>
  );
}
