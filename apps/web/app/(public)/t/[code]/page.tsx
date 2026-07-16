import type { Metadata } from "next";

import TrackerLanding from "@/components/trackers/TrackerLanding";
import { normalizeTrackerCode } from "@/lib/tracker-status";
import { getCurrentUser } from "@/server/auth/context";
import { getPublicTracker } from "@/server/dal/trackers";

/**
 * `/t/{code}` (SPEC §7, §17.4) — the PUBLIC tracker landing a QR scan opens.
 * Server component: resolves the masked public status (never the owner) and
 * whether the visitor is signed in, then hands off to the client for the
 * register / status experience. Mobile-first.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tracker",
  description: "Register or check a Back2You tracker.",
};

export default async function TrackerPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: raw } = await params;
  const code = normalizeTrackerCode(raw);
  const tracker = code ? await getPublicTracker(code) : null;
  const user = await getCurrentUser();

  return <TrackerLanding code={code ?? raw} tracker={tracker} isAuthed={Boolean(user)} />;
}
