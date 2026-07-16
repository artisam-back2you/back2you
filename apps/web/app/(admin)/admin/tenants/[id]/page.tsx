import type { Metadata } from "next";
import { notFound } from "next/navigation";

import TenantDetail from "@/components/admin/TenantDetail";
import { adminGetTenant, type AdminTenantDetail } from "@/server/dal/admin/tenants";

/**
 * `/admin/tenants/:id` (SPEC §8.3) — SuperAdmin tenant configuration + usage.
 * The `(admin)` layout gates SUPER_ADMIN; an unknown id becomes a 404.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Tenant" };

export default async function AdminTenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let tenant: AdminTenantDetail;
  try {
    tenant = await adminGetTenant(id);
  } catch {
    notFound();
  }
  return <TenantDetail tenant={tenant} />;
}
