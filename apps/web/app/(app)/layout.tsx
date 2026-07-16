import { redirect } from "next/navigation";

import AppShell from "@/components/app-shell/AppShell";
import { getCurrentUser } from "@/server/auth/context";
import { getSessionProfile } from "@/server/auth/me";
import { prisma } from "@/server/db";

/**
 * Staff/Admin dashboard layout (SPEC §8.2). Server component: it resolves the
 * session server-side and redirects unauthenticated visitors to /login BEFORE any
 * dashboard chrome renders. This is a convenience gate — the real authorization
 * boundary is still the DAL behind every data call (AGENT.md §3). `DEFAULT` users
 * have no dashboard, so they are bounced to the public search hub.
 */
export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "DEFAULT") redirect("/");

  const profile = await getSessionProfile(user.userId, prisma);
  if (!profile) redirect("/login");

  return (
    <AppShell
      profile={{
        name: profile.name,
        role: profile.role,
        tenantName: profile.tenant?.displayName ?? null,
      }}
    >
      {children}
    </AppShell>
  );
}
