"use client";

import { useActionState } from "react";

import { loginAction, type LoginActionState } from "./actions";

/**
 * Login form (BRAND §4/§5 glass-card auth surface). A thin client component over
 * the `loginAction` server action via `useActionState`, so validation, argon2
 * verification, rate-limiting, and session issuance all happen server-side. The
 * rate-limit / invalid-credential outcomes surface as a friendly inline message.
 */

const initialState: LoginActionState = {};

export function LoginForm({
  next,
  tenantSlug,
}: {
  next: string;
  tenantSlug: string | null;
}) {
  const [state, formAction, pending] = useActionState(
    loginAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-stack-lg">
      <input type="hidden" name="next" value={next} />
      {tenantSlug ? <input type="hidden" name="t" value={tenantSlug} /> : null}

      <div className="flex flex-col gap-stack-sm">
        <label
          htmlFor="username"
          className="text-sm font-semibold text-on-surface"
        >
          Username
        </label>
        <input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          required
          autoFocus
          className="rounded-lg border border-outline-variant bg-surface-container-lowest px-stack-md py-stack-md text-on-surface outline-none transition-colors focus:border-primary"
        />
      </div>

      <div className="flex flex-col gap-stack-sm">
        <label
          htmlFor="password"
          className="text-sm font-semibold text-on-surface"
        >
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="rounded-lg border border-outline-variant bg-surface-container-lowest px-stack-md py-stack-md text-on-surface outline-none transition-colors focus:border-primary"
        />
      </div>

      {state.error ? (
        <p
          role="alert"
          className="flex items-center gap-base rounded-lg bg-error-container px-stack-md py-stack-md text-sm font-medium text-on-error-container"
        >
          <span className="material-symbols-outlined text-base" aria-hidden>
            error
          </span>
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="mt-stack-sm inline-flex items-center justify-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold uppercase tracking-wide text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
