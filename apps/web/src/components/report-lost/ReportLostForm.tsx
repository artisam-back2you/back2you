"use client";

import { useState } from "react";

/**
 * Public "report a lost item" form (issue #46, SPEC §8.1). POSTs to
 * `/api/report-lost` (same-origin) to persist the report + opt in to a match
 * notification. Keeps the flow honest: on success it shows the reference code and
 * whether proactive alerts are on (they need a contact).
 */
export default function ReportLostForm({ tenantSlug }: { tenantSlug?: string }) {
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState("");
  const [notifyOptIn, setNotifyOptIn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ referenceCode: string; notifyEnabled: boolean } | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const url = tenantSlug ? `/api/report-lost?t=${encodeURIComponent(tenantSlug)}` : "/api/report-lost";
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          category: category.trim(),
          description: description.trim(),
          ...(contact.trim() ? { contact: contact.trim() } : {}),
          notifyOptIn,
        }),
      });
      const json = (await res.json()) as {
        data?: { referenceCode: string; notifyEnabled: boolean } | null;
        error?: { message?: string } | null;
      };
      if (!res.ok || json.error || !json.data) {
        setError(json.error?.message ?? "Could not submit your report.");
        return;
      }
      setDone({ referenceCode: json.data.referenceCode, notifyEnabled: json.data.notifyEnabled });
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-2xl border border-outline-variant/60 bg-white/70 p-5 backdrop-blur-md">
        <h2 className="text-lg font-bold text-on-surface">Report registered</h2>
        <p className="mt-stack-sm text-sm text-on-surface-variant">
          Your reference is <span className="font-mono font-semibold text-on-surface">{done.referenceCode}</span>.{" "}
          {done.notifyEnabled
            ? "We'll email or message you if a matching found item is logged."
            : "Add a contact next time to get a proactive alert on a match — for now, search anytime."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant/60 bg-white/70 p-5 backdrop-blur-md">
      <h2 className="text-lg font-bold text-on-surface">Register your lost item</h2>
      {error ? (
        <p className="rounded-lg bg-error/10 px-3 py-2 text-sm font-medium text-error" role="alert">
          {error}
        </p>
      ) : null}
      <label className="flex flex-col gap-base">
        <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Category</span>
        <input
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="e.g. Water bottle, Jacket, Phone"
          className={inputCls}
        />
      </label>
      <label className="flex flex-col gap-base">
        <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Description</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="Blue metal water bottle with a dented lid and a sticker"
          className={`${inputCls} resize-y`}
        />
      </label>
      <label className="flex flex-col gap-base">
        <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
          Contact (email or phone, optional)
        </span>
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="you@example.com"
          className={inputCls}
        />
      </label>
      <label className="flex items-center gap-stack-sm text-sm text-on-surface">
        <input type="checkbox" checked={notifyOptIn} onChange={(e) => setNotifyOptIn(e.target.checked)} />
        Notify me when a matching item is found
      </label>
      <button
        type="button"
        onClick={submit}
        disabled={busy || category.trim() === "" || description.trim().length < 3}
        className="self-start rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
      >
        {busy ? "Submitting…" : "Register report"}
      </button>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary";
