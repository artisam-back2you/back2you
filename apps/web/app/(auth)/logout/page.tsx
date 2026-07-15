import type { Metadata } from "next";

import { logoutAction } from "./actions";

/**
 * /logout (SPEC §8.4). A minimal confirmation surface whose button submits the
 * `logoutAction` server action (a POST — no session mutation on a bare GET).
 */
export const metadata: Metadata = {
  title: "Sign out",
  description: "Sign out of Back2You.",
};

export default function LogoutPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-container-mobile py-gutter">
      <div className="w-full max-w-sm rounded-2xl border border-outline-variant bg-surface-container-lowest p-container-desktop text-center shadow-xl">
        <h1 className="text-xl font-bold text-on-surface">Sign out</h1>
        <p className="mt-stack-md text-sm text-on-surface-variant">
          You&rsquo;re about to end your session on this device.
        </p>
        <form action={logoutAction} className="mt-stack-lg">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold uppercase tracking-wide text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
          >
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
