import Link from "next/link";
import { redirect } from "next/navigation";

import { logoutAction } from "@/app/(auth)/logout/actions";
import { getCurrentUser } from "@/server/auth/context";

/**
 * SuperAdmin console layout (SPEC §8.3, §2; issue #17). Server component: gates
 * the ENTIRE `/admin` tree to SUPER_ADMIN before any chrome renders (the real
 * boundary is still the admin DAL behind every call — AGENT.md §3). This is a
 * platform-operator surface that sits OUTSIDE any tenant scope, so it uses its
 * own minimal shell rather than the tenant `AppShell`.
 */
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/admin/tenants", label: "Tenants" },
  { href: "/admin/system", label: "System" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "SUPER_ADMIN") redirect("/dashboard");

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-stack-lg border-b border-outline-variant bg-inverse-surface px-container-mobile py-3 text-inverse-on-surface md:px-container-desktop">
        <span className="flex items-center gap-base font-bold tracking-tight">
          <span className="material-symbols-outlined text-[20px]" aria-hidden>
            shield_person
          </span>
          Platform Admin
        </span>
        <nav className="flex items-center gap-stack-md text-sm">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="font-medium opacity-80 transition-opacity hover:opacity-100">
              {n.label}
            </Link>
          ))}
        </nav>
        <form action={logoutAction} className="ml-auto">
          <button
            type="submit"
            className="rounded-full border border-inverse-on-surface/30 px-3 py-1.5 text-xs font-semibold transition-all hover:bg-inverse-on-surface/10"
          >
            Sign out
          </button>
        </form>
      </header>
      <main>{children}</main>
    </div>
  );
}
