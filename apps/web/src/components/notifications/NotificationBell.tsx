"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { NotificationView } from "@/lib/notifications";

/**
 * In-app notification bell (SPEC §11; issue #13). Lives in the dashboard top nav.
 * Polls `/api/notifications` for the caller's own in-app notifications, shows an
 * unread badge, and lets the user open the list + mark items read. Display copy
 * is server-rendered from PII-free payloads — this component never sees a name,
 * contact, or photo.
 */

interface Feed {
  items: NotificationView[];
  unread: number;
}

async function fetchFeed(): Promise<Feed> {
  try {
    const res = await fetch("/api/notifications", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) return { items: [], unread: 0 };
    return { items: (json.data ?? []) as NotificationView[], unread: Number(json.meta?.unread ?? 0) };
  } catch {
    return { items: [], unread: 0 };
  }
}

const timeFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function NotificationBell() {
  const [feed, setFeed] = useState<Feed>({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Poll. The fetch is awaited BEFORE any setState (both here and in the
  // interval), so nothing is set synchronously in the effect body.
  useEffect(() => {
    let active = true;
    const apply = (f: Feed) => {
      if (active) setFeed(f);
    };
    void (async () => {
      apply(await fetchFeed());
    })();
    const t = setInterval(async () => apply(await fetchFeed()), 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  // Close on outside click / Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(id: string) {
    setFeed((f) => ({
      items: f.items.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)),
      unread: Math.max(0, f.unread - (f.items.find((n) => n.id === id && !n.readAt) ? 1 : 0)),
    }));
    try {
      await fetch(`/api/notifications/${id}/read`, { method: "POST" });
    } catch {
      /* optimistic — a poll will reconcile */
    }
  }

  async function markAll() {
    setFeed((f) => ({ items: f.items.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })), unread: 0 }));
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
    } catch {
      /* optimistic */
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${feed.unread ? ` (${feed.unread} unread)` : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        className="relative rounded-full p-2 text-on-surface-variant transition-all hover:bg-surface-container active:scale-95"
      >
        <span className="material-symbols-outlined" aria-hidden>
          notifications
        </span>
        {feed.unread > 0 ? (
          <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-error px-1 text-[10px] font-bold text-on-error">
            {feed.unread > 9 ? "9+" : feed.unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[92vw] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xl">
          <div className="flex items-center justify-between border-b border-outline-variant px-4 py-3">
            <span className="text-sm font-semibold text-on-surface">Notifications</span>
            {feed.unread > 0 ? (
              <button type="button" onClick={markAll} className="text-xs font-semibold text-primary hover:underline">
                Mark all read
              </button>
            ) : null}
          </div>
          {feed.items.length === 0 ? (
            <div className="flex flex-col items-center gap-stack-sm p-8 text-center">
              <span className="material-symbols-outlined text-3xl text-outline" aria-hidden>
                notifications_off
              </span>
              <p className="text-sm text-on-surface-variant">You&apos;re all caught up.</p>
            </div>
          ) : (
            <ul className="max-h-96 divide-y divide-outline-variant overflow-y-auto">
              {feed.items.map((n) => {
                const inner = (
                  <div className="flex items-start gap-stack-md px-4 py-3">
                    <span
                      className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${
                        n.readAt ? "bg-surface-container text-on-surface-variant" : "bg-primary/10 text-primary"
                      }`}
                      aria-hidden
                    >
                      <span className="material-symbols-outlined text-[18px]">{n.icon}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-base">
                        <span className="text-sm font-semibold text-on-surface">{n.title}</span>
                        {!n.readAt ? <span className="size-2 rounded-full bg-primary" aria-label="unread" /> : null}
                      </div>
                      <p className="text-xs text-on-surface-variant">{n.body}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wide text-outline">
                        {timeFmt.format(new Date(n.createdAt))}
                      </p>
                    </div>
                  </div>
                );
                return (
                  <li key={n.id}>
                    {n.href ? (
                      <Link href={n.href} onClick={() => { void markRead(n.id); setOpen(false); }} className="block transition-all hover:bg-background">
                        {inner}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => void markRead(n.id)} className="block w-full text-left transition-all hover:bg-background">
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
