"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { logoutAction } from "@/app/(auth)/logout/actions";
import NotificationBell from "@/components/notifications/NotificationBell";

/**
 * Staff/Admin dashboard shell (SPEC §8, BRAND §5 "side + top nav"). Client
 * component so the sidebar can collapse into a drawer on mobile and highlight the
 * active route. Authorization + the profile come from the server layout; this
 * only renders chrome. Logout is the origin-verified server action.
 */

export interface ShellProfile {
  name: string;
  role: string;
  tenantName: string | null;
  /** Tenant logo (white-label, issue #15). When set, replaces the icon mark. */
  logoUrl?: string | null;
}

interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Admin-only entries (Settings) are hidden from Staff. */
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/inventory", label: "Inventory", icon: "inventory_2" },
  { href: "/claims", label: "Claims", icon: "assignment_turned_in" },
  { href: "/trackers", label: "Trackers", icon: "qr_code_2" },
  { href: "/locations", label: "Locations", icon: "location_on" },
  { href: "/reports", label: "Reports", icon: "monitoring" },
  { href: "/users", label: "Users", icon: "group", adminOnly: true },
  { href: "/settings", label: "Settings", icon: "settings", adminOnly: true },
];

function isAdmin(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

function roleLabel(role: string): string {
  return role
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export default function AppShell({
  profile,
  children,
}: {
  profile: ShellProfile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const items = NAV.filter((item) => !item.adminOnly || isAdmin(profile.role));

  const nav = (
    <nav className="flex flex-col gap-1" aria-label="Primary">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          onClick={() => setOpen(false)}
          aria-current={isActive(item.href) ? "page" : undefined}
          className={`flex items-center gap-stack-md rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
            isActive(item.href)
              ? "bg-primary text-on-primary shadow-sm shadow-primary/20"
              : "text-on-surface-variant hover:bg-surface-container"
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden>
            {item.icon}
          </span>
          {item.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-background">
      {/* ── Sidebar (desktop) ─────────────────────────────────────── */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-outline-variant bg-surface-container-lowest px-4 py-6 lg:flex">
        <BrandMark tenantName={profile.tenantName} logoUrl={profile.logoUrl} />
        <div className="mt-8 flex-1">{nav}</div>
        <UserCard profile={profile} />
      </aside>

      {/* ── Mobile drawer ─────────────────────────────────────────── */}
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-inverse-surface/40"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[80%] flex-col border-r border-outline-variant bg-surface-container-lowest px-4 py-6">
            <BrandMark tenantName={profile.tenantName} logoUrl={profile.logoUrl} />
            <div className="mt-8 flex-1">{nav}</div>
            <UserCard profile={profile} />
          </aside>
        </div>
      ) : null}

      {/* ── Main column ───────────────────────────────────────────── */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center gap-stack-md border-b border-outline-variant bg-surface/80 px-container-mobile py-3 backdrop-blur md:px-container-desktop">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
            className="rounded-full p-2 text-on-surface-variant transition-all hover:bg-surface-container active:scale-95 lg:hidden"
          >
            <span className="material-symbols-outlined" aria-hidden>
              menu
            </span>
          </button>
          <span className="text-sm font-semibold text-on-surface lg:hidden">
            {profile.tenantName ?? "Back2You"}
          </span>
          <div className="ml-auto flex items-center gap-stack-md">
            <span className="hidden text-sm text-on-surface-variant sm:inline">
              {profile.tenantName ?? "Platform"}
            </span>
            <NotificationBell />
            <form action={logoutAction}>
              <button
                type="submit"
                className="inline-flex items-center gap-base rounded-full border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden>
                  logout
                </span>
                Sign out
              </button>
            </form>
          </div>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}

function BrandMark({
  tenantName,
  logoUrl,
}: {
  tenantName: string | null;
  logoUrl?: string | null;
}) {
  return (
    <div className="flex items-center gap-stack-md px-2">
      <LogoMark logoUrl={logoUrl} tenantName={tenantName} />
      <div className="min-w-0">
        <div className="truncate text-sm font-bold tracking-tight text-on-surface">
          {tenantName ?? "Back2You"}
        </div>
        <div className="truncate text-[11px] text-on-surface-variant">
          Lost &amp; Found
        </div>
      </div>
    </div>
  );
}

/**
 * The brand icon: a tenant-configured logo when set, else the default icon tile.
 * The logo URL is an arbitrary (validated https/same-origin) tenant value, not an
 * allow-listed `next/image` domain — `images.remotePatterns` stays empty for
 * SSRF-hardening — so a plain <img>, capped at 32px tall (BRAND §8), is correct.
 */
function LogoMark({
  logoUrl,
  tenantName,
}: {
  logoUrl?: string | null;
  tenantName: string | null;
}) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={tenantName ?? "Back2You"} className="max-h-8 w-auto object-contain" />;
  }
  return (
    <span
      className="flex size-9 items-center justify-center rounded-xl bg-primary text-on-primary"
      aria-hidden
    >
      <span className="material-symbols-outlined text-[20px]">move_to_inbox</span>
    </span>
  );
}

function UserCard({ profile }: { profile: ShellProfile }) {
  return (
    <div className="mt-4 flex items-center gap-stack-md rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5">
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container text-xs font-bold"
        aria-hidden
      >
        {profile.name.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold text-on-surface">
          {profile.name}
        </div>
        <div className="truncate text-[11px] text-on-surface-variant">
          {roleLabel(profile.role)}
        </div>
      </div>
    </div>
  );
}
