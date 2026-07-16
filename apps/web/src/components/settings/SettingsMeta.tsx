"use client";

import { useState } from "react";

import type { MetaConfigView } from "@/lib/meta";

/**
 * Meta (Messenger / WhatsApp) integration editor (issue #14). Admin-only.
 *
 * Routing ids (Page ID / phone-number-id) map an inbound webhook to this tenant;
 * the access tokens let the bot reply as this tenant's Page/number. Tokens are
 * WRITE-ONLY — the server encrypts them at rest and never returns them, so the
 * form shows only "Configured ✓" and sends a token only when a new value is
 * typed. Submits to `PATCH /api/settings/meta`.
 */
export default function SettingsMeta({ initial }: { initial: MetaConfigView }) {
  const [pageId, setPageId] = useState(initial.pageId ?? "");
  const [phoneNumberId, setPhoneNumberId] = useState(initial.phoneNumberId ?? "");
  const [pageToken, setPageToken] = useState("");
  const [waToken, setWaToken] = useState("");
  const [hasPageToken, setHasPageToken] = useState(initial.hasPageToken);
  const [hasWaToken, setHasWaToken] = useState(initial.hasWaToken);
  const [status, setStatus] = useState<
    { kind: "idle" | "saving" | "ok" } | { kind: "error"; msg: string }
  >({ kind: "idle" });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setStatus({ kind: "saving" });
    // Only send fields the admin actually changed; tokens only when typed.
    const patch: Record<string, string | null> = {
      pageId: pageId.trim() || null,
      phoneNumberId: phoneNumberId.trim() || null,
    };
    if (pageToken.trim()) patch.pageToken = pageToken.trim();
    if (waToken.trim()) patch.waToken = waToken.trim();

    try {
      const res = await fetch("/api/settings/meta", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = (await res.json()) as { data?: MetaConfigView; error?: { message?: string } };
      if (!res.ok || !json.data) throw new Error(json.error?.message ?? "Failed to save.");
      setHasPageToken(json.data.hasPageToken);
      setHasWaToken(json.data.hasWaToken);
      setPageToken("");
      setWaToken("");
      setStatus({ kind: "ok" });
    } catch (err) {
      setStatus({ kind: "error", msg: err instanceof Error ? err.message : "Failed to save." });
    }
  }

  const field = "rounded-lg border border-outline-variant bg-surface-container-lowest px-stack-md py-stack-md text-on-surface outline-none transition-colors focus:border-primary";
  const label = "text-sm font-semibold text-on-surface";

  return (
    <form onSubmit={save} className="flex flex-col gap-stack-lg rounded-2xl border border-outline-variant/50 bg-surface-container-lowest/60 p-gutter">
      <div>
        <h2 className="text-lg font-bold text-on-surface">Messenger &amp; WhatsApp bot</h2>
        <p className="mt-stack-sm text-sm text-on-surface-variant">
          Let people search your lost &amp; found from Meta Messenger or WhatsApp. Paste the Page
          ID / phone-number ID and access tokens from your Meta app. Tokens are encrypted at rest
          and never shown again.
        </p>
      </div>

      <div className="grid gap-stack-lg sm:grid-cols-2">
        <div className="flex flex-col gap-stack-sm">
          <label htmlFor="pageId" className={label}>Messenger Page ID</label>
          <input id="pageId" name="pageId" inputMode="numeric" value={pageId} onChange={(e) => setPageId(e.target.value)} className={field} placeholder="1029384756" />
        </div>
        <div className="flex flex-col gap-stack-sm">
          <label htmlFor="phoneNumberId" className={label}>WhatsApp phone-number ID</label>
          <input id="phoneNumberId" name="phoneNumberId" inputMode="numeric" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} className={field} placeholder="1122334455" />
        </div>
        <div className="flex flex-col gap-stack-sm">
          <label htmlFor="pageToken" className={label}>
            Messenger Page access token {hasPageToken ? <span className="text-tertiary">· Configured ✓</span> : null}
          </label>
          <input id="pageToken" name="pageToken" type="password" autoComplete="off" value={pageToken} onChange={(e) => setPageToken(e.target.value)} className={field} placeholder={hasPageToken ? "•••••••• (leave blank to keep)" : "EAAG…"} />
        </div>
        <div className="flex flex-col gap-stack-sm">
          <label htmlFor="waToken" className={label}>
            WhatsApp access token {hasWaToken ? <span className="text-tertiary">· Configured ✓</span> : null}
          </label>
          <input id="waToken" name="waToken" type="password" autoComplete="off" value={waToken} onChange={(e) => setWaToken(e.target.value)} className={field} placeholder={hasWaToken ? "•••••••• (leave blank to keep)" : "EAAG…"} />
        </div>
      </div>

      <div className="flex items-center gap-stack-md">
        <button type="submit" disabled={status.kind === "saving"} className="inline-flex items-center justify-center rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold uppercase tracking-wide text-on-primary transition-all active:scale-95 disabled:opacity-60">
          {status.kind === "saving" ? "Saving…" : "Save integration"}
        </button>
        {status.kind === "ok" ? <span className="text-sm font-medium text-tertiary">Saved.</span> : null}
        {status.kind === "error" ? <span role="alert" className="text-sm font-medium text-error">{status.msg}</span> : null}
      </div>
    </form>
  );
}
