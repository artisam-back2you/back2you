import type { Metadata } from "next";

import TrackersManager from "@/components/trackers/TrackersManager";
import { getCurrentUser } from "@/server/auth/context";

/**
 * `/trackers` (SPEC §8.2, §10.5) — tracker management. Any signed-in user can
 * register + manage their own tags; Staff see the tenant grid and can link a
 * found tracker to an item; Admins can issue batches. Thin server component: it
 * resolves the caller's role so the client shows the right sections; all data +
 * authorization flow through the tenant-scoped, RBAC-gated `/api/trackers` API.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trackers",
  description: "Register, manage, and link QR trackers.",
};

export default async function TrackersPage() {
  const user = await getCurrentUser();
  const role = user?.role ?? "DEFAULT";
  const isStaff = role === "STAFF" || role === "ADMIN" || role === "SUPER_ADMIN";
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  return <TrackersManager isStaff={isStaff} isAdmin={isAdmin} />;
}
