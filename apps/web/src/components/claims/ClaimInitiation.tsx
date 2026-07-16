"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Claim initiation form (SPEC §8.1; issue #11). Reached from a search match's
 * "Start a claim" (the URL carries the ITEM masked ref). Collects the claimant's
 * name + contact, POSTs `/api/claims`, then routes to the confirmation page keyed
 * by the returned claim reference. No item detail is revealed here (privacy).
 */
export default function ClaimInitiation({
  itemRef,
  tenantSlug,
}: {
  itemRef: string;
  tenantSlug?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const home = tenantSlug ? `/?t=${encodeURIComponent(tenantSlug)}` : "/";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/claims${tenantSlug ? `?t=${encodeURIComponent(tenantSlug)}` : ""}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            itemRef,
            claimantName: name.trim(),
            claimantContact: contact.trim(),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not start your claim.");
        return;
      }
      const ref = json.data.referenceCode as string;
      router.push(`/claim/${encodeURIComponent(ref)}${tenantSlug ? `?t=${encodeURIComponent(tenantSlug)}` : ""}`);
    } catch {
      setError("Could not start your claim. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="flex flex-col gap-stack-md">
        <Link href={home} className="inline-flex items-center gap-base text-sm font-semibold text-primary hover:underline">
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            arrow_back
          </span>
          Back to search
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">
          Is this your item?
        </h1>
        <p className="text-sm text-on-surface-variant">
          Tell us how to reach you. Staff will verify your claim in person before
          releasing the item — for everyone&apos;s privacy, details stay hidden
          until then.
        </p>
      </header>

      {error ? (
        <div role="alert" className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container">
          {error}
        </div>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/80 p-6 backdrop-blur-md">
        <label className="flex flex-col gap-stack-sm text-sm">
          <span className="font-medium text-on-surface-variant">
            Your name <span className="text-error">*</span>
          </span>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-stack-sm text-sm">
          <span className="font-medium text-on-surface-variant">
            Email or phone <span className="text-error">*</span>
          </span>
          <input
            required
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            maxLength={160}
            placeholder="you@example.com or +1 555 000 1234"
            className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-stack-sm text-sm">
          <span className="font-medium text-on-surface-variant">
            Anything that proves it&apos;s yours? (optional)
          </span>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="e.g. a distinguishing mark, contents, or where you lost it"
            className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !name.trim() || !contact.trim()}
          className="inline-flex items-center justify-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            assignment_turned_in
          </span>
          {busy ? "Starting your claim…" : "Start my claim"}
        </button>
      </form>
    </>
  );
}
