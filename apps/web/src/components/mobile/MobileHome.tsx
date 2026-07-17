"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { capabilities, getPlatform, type Capabilities, type Platform } from "@/lib/native-bridge";

interface DeviceInfo {
  platform: Platform;
  caps: Capabilities | null;
}

// Reading the injected `window.Capacitor` runtime is an EXTERNAL, SSR-unsafe
// value, so use `useSyncExternalStore` (not an effect): the server renders the
// web default and the client swaps in the real device info after hydration, with
// no mismatch and no cascading setState. Capabilities are static per session, so
// the snapshot is cached (stable ref) and `subscribe` is a no-op.
const SERVER_SNAPSHOT: DeviceInfo = { platform: "web", caps: null };
let clientCache: DeviceInfo | null = null;
function getSnapshot(): DeviceInfo {
  if (!clientCache) clientCache = { platform: getPlatform(), caps: capabilities() };
  return clientCache;
}
const noopSubscribe = () => () => {};

function useDevice(): DeviceInfo {
  return useSyncExternalStore(noopSubscribe, getSnapshot, () => SERVER_SNAPSHOT);
}

/**
 * Mobile-first entry hub (issue #18) — the `/m` route the Capacitor shell loads.
 * Big touch targets for the two mobile-first journeys (log a found item, register
 * a tracker), reusing the existing web flows. Device capabilities are read from
 * the native bridge on the CLIENT only (it reads `window`) to avoid a hydration
 * mismatch, so a plain browser and the native app render the same shell with the
 * right affordances.
 */

const JOURNEYS = [
  {
    href: "/inventory/new",
    title: "Log a found item",
    body: "Snap photos, add a category & location, and post it to the lost & found.",
    icon: "add_a_photo",
    cap: "camera" as const,
  },
  {
    href: "/trackers",
    title: "Register a tracker",
    body: "Scan a Back2You QR tag to claim ownership, or report one lost.",
    icon: "qr_code_scanner",
    cap: "qrScan" as const,
  },
];

export default function MobileHome() {
  const { platform, caps } = useDevice();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-stack-lg px-container-mobile py-gutter">
      <header className="flex flex-col gap-stack-sm pt-stack-lg">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">Back2You</h1>
        <p className="text-sm text-on-surface-variant">
          Reunite lost things with their owners — right from your phone.
        </p>
      </header>

      <div className="flex flex-col gap-stack-md">
        {JOURNEYS.map((j) => {
          const available = caps?.[j.cap] ?? true;
          return (
            <Link
              key={j.href}
              href={j.href}
              className="flex items-start gap-stack-md rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-gutter transition-transform active:scale-[0.98]"
            >
              <span className="material-symbols-outlined shrink-0 rounded-xl bg-primary/10 p-stack-md text-primary" aria-hidden>
                {j.icon}
              </span>
              <span className="flex flex-col gap-base">
                <span className="text-base font-semibold text-on-surface">{j.title}</span>
                <span className="text-sm text-on-surface-variant">{j.body}</span>
                {!available ? (
                  <span className="text-xs font-medium text-error">Not available on this device</span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </div>

      <Link
        href="/search"
        className="rounded-full bg-primary px-gutter py-stack-md text-center text-sm font-semibold uppercase tracking-wide text-on-primary active:scale-95"
      >
        Search for something you lost
      </Link>

      <footer className="mt-auto flex flex-wrap items-center gap-base pt-gutter text-xs text-on-surface-variant">
        <span className="rounded-full bg-surface-container px-stack-md py-base">
          {platform === "web" ? "Web app" : `Native · ${platform}`}
        </span>
        {caps ? (
          <>
            {caps.camera ? <Cap label="Camera" /> : null}
            {caps.qrScan ? <Cap label="QR scan" /> : null}
            {caps.geolocation ? <Cap label="Location" /> : null}
            {caps.push ? <Cap label="Push" /> : null}
          </>
        ) : null}
      </footer>
    </main>
  );
}

function Cap({ label }: { label: string }) {
  return <span className="rounded-full bg-surface-container px-stack-md py-base">{label}</span>;
}
