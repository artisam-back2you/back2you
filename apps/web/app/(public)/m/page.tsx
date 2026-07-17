import type { Metadata } from "next";

import MobileHome from "@/components/mobile/MobileHome";

/**
 * `/m` (issue #18) — the mobile-first entry the Capacitor shell loads (SPEC §3,
 * §13). Public; a thin server wrapper around the client hub that reads native
 * capabilities. Deeper flows (log item, register tracker) reuse the existing
 * responsive pages.
 */
export const metadata: Metadata = {
  title: "Back2You Mobile",
  description: "Log found items and register trackers from your phone.",
};

export default function MobilePage() {
  return <MobileHome />;
}
