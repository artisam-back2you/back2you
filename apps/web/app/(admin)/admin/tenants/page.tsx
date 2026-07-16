import type { Metadata } from "next";

import TenantsConsole from "@/components/admin/TenantsConsole";
import { adminListTenants } from "@/server/dal/admin/tenants";

/**
 * `/admin/tenants` (SPEC §8.3) — SuperAdmin tenant list + provisioning. The
 * `(admin)` layout has already gated SUPER_ADMIN; the DAL re-checks.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tenants",
  description: "Provision and configure platform tenants.",
};

export default async function AdminTenantsPage() {
  const tenants = await adminListTenants();
  return <TenantsConsole initial={tenants} />;
}
