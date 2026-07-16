import type { Metadata } from "next";

import ReportsView from "@/components/reports/ReportsView";
import { getCurrentUser } from "@/server/auth/context";

/**
 * `/reports` (SPEC §8.2, §12) — inventory & claims reports (Staff) plus a
 * read-only audit trail (Admin). Thin server component: it resolves the caller's
 * role so the client shows the Admin-only audit section; all data + authorization
 * flow through the tenant-scoped, RBAC-gated reports API.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reports",
  description: "Inventory and claims reports, CSV export, and the audit trail.",
};

export default async function ReportsPage() {
  const user = await getCurrentUser();
  const canViewAudit = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  return <ReportsView canViewAudit={canViewAudit} />;
}
