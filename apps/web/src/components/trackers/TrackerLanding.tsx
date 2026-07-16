"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { PublicTracker } from "@/server/dal/trackers";

/**
 * Public tracker landing (issue #12). Renders the masked status and, for a
 * signed-in visitor, lets them register an UNREGISTERED tag. It NEVER shows the
 * owner — a finder who scans a lost tag is told the platform will broker contact
 * (SPEC §7). PII-free by construction (the server only sends a masked view).
 */
export default function TrackerLanding({
  code,
  tracker,
  isAuthed,
}: {
  code: string;
  tracker: PublicTracker | null;
  isAuthed: boolean;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function register() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/trackers/${code}/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemLabel: label.trim() || undefined }),
      });
      const json = (await res.json()) as { error?: { message?: string } | null };
      if (!res.ok || json.error) {
        setError(json.error?.message ?? "Could not register this tag.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-stack-lg px-container-mobile py-stack-lg">
      <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center">
        <span className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-primary text-on-primary">
          <span className="material-symbols-outlined text-[28px]" aria-hidden>
            qr_code_2
          </span>
        </span>
        <div className="font-mono text-sm font-semibold tracking-wide text-on-surface-variant">{code}</div>

        {!tracker ? (
          <Body title="Unknown tag" tone="muted">
            This tracker code isn’t recognized. Check the code and try again.
          </Body>
        ) : tracker.status === "UNREGISTERED" ? (
          <div className="mt-4">
            <h1 className="text-lg font-bold text-on-surface">Register this tag</h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              Claim ownership so {tracker.tenantName ?? "the venue"} can reunite you with it if it’s found.
            </p>
            {isAuthed ? (
              <div className="mt-4 flex flex-col gap-stack-md">
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Label (optional) — e.g. Blue backpack"
                  maxLength={120}
                  className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={register}
                  disabled={busy}
                  className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
                >
                  {busy ? "Registering…" : "Register ownership"}
                </button>
                {error ? <span className="text-sm font-medium text-error">{error}</span> : null}
              </div>
            ) : (
              <Link
                href={`/login?next=/t/${code}`}
                className="mt-4 inline-block rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90"
              >
                Sign in to register
              </Link>
            )}
          </div>
        ) : tracker.status === "REPORTED_LOST" ? (
          <Body title="This item is reported lost" tone="primary">
            Thanks for scanning. The owner has been notified through {tracker.tenantName ?? "the venue"} — please hand
            it in there. Your details stay private; the platform brokers the return.
          </Body>
        ) : tracker.status === "RECOVERED" ? (
          <Body title="Already recovered" tone="muted">
            This tag’s item has been returned to its owner.
          </Body>
        ) : (
          <Body title="Registered tag" tone="muted">
            This tracker is registered. If you found it, hand it in to {tracker.tenantName ?? "the venue"} — they’ll
            reach the owner for you.
          </Body>
        )}
      </div>
      <Link href="/" className="text-center text-xs font-medium text-on-surface-variant hover:text-on-surface">
        ← Back2You
      </Link>
    </main>
  );
}

function Body({
  title,
  children,
  tone,
}: {
  title: string;
  children: React.ReactNode;
  tone: "muted" | "primary";
}) {
  return (
    <div className="mt-4">
      <h1 className={`text-lg font-bold ${tone === "primary" ? "text-primary" : "text-on-surface"}`}>{title}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{children}</p>
    </div>
  );
}
