import type { Metadata } from "next";
import { redirect } from "next/navigation";

import SettingsBranding from "@/components/settings/SettingsBranding";
import { getCurrentUser } from "@/server/auth/context";
import { getMyTenantBranding } from "@/server/dal/tenants";

/**
 * `/settings` (SPEC §8.2, §17.7; BRAND.md §8) — tenant white-label branding.
 * Admin only. Thin server component: it resolves the caller, bounces non-Admins
 * (the DAL is the real gate — `branding:edit`), loads the current branding, and
 * hands it to the client form, which PATCHes `/api/tenants/:id`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings",
  description: "White-label branding: colors, logo, name, and font.",
};

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const admin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  if (!admin || !user.tenantId) redirect("/dashboard");

  const branding = await getMyTenantBranding();
  return <SettingsBranding tenantId={user.tenantId} initial={branding} />;
}
