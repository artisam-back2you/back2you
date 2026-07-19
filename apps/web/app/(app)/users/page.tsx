import type { Metadata } from "next";
import { redirect } from "next/navigation";

import UsersManager from "@/components/users/UsersManager";
import { getCurrentUser } from "@/server/auth/context";
import { listTenantUsers } from "@/server/dal/users";

/**
 * `/users` (SPEC §8.2, §10.6; issue #45) — tenant user management. Admin only.
 * Thin server component: it resolves the caller, bounces non-Admins (the DAL is
 * the real gate — `user:manage`), loads the tenant's users, and hands them to
 * the client manager, which calls `/api/users`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Users",
  description: "Manage the people in your workspace and their roles.",
};

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const admin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  if (!admin || !user.tenantId) redirect("/dashboard");

  const users = await listTenantUsers();
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <UsersManager initial={users} currentUserId={user.userId} />
    </div>
  );
}
