import "server-only";

/**
 * Server-side tenant resolution (SPEC §8, §4).
 *
 * The active tenant is derived from the REQUEST on the server — by host (custom
 * domain or `<slug>.<root>` subdomain) or by an explicit `?t=<slug>` override —
 * never from client-controlled body input. The resolved tenant seeds the request
 * context; a user's role + tenant still come from the session (see
 * `server/auth/context.ts`), this only selects which tenant's data is in view.
 *
 * The pure resolver `resolveTenant({ host, slug }, deps)` is dependency-injected
 * for unit testing; `resolveTenantFromRequest()` wires the live `headers()`.
 */

/** The tenant fields callers need for branding + scoping. */
export interface ResolvedTenant {
  id: string;
  slug: string;
  displayName: string;
  host: string | null;
}

/** Minimal Prisma surface for tenant lookup — keeps the resolver mockable. */
export interface TenantReader {
  tenant: {
    findFirst(args: {
      where: Record<string, unknown>;
      select: { id: true; slug: true; displayName: true; host: true };
    }): Promise<ResolvedTenant | null>;
  };
}

export interface ResolveTenantInput {
  /** Full host header, may include a port (e.g. "demo.back2you.app:3000"). */
  host?: string | null;
  /** Explicit `?t=<slug>` override (dev / preview convenience). */
  slug?: string | null;
}

export interface ResolveTenantDeps {
  prisma: TenantReader;
  /**
   * Apex domains under which a first label is treated as a tenant subdomain.
   * Defaults to `APP_ROOT_DOMAINS` env (comma-separated) or none.
   */
  rootDomains?: string[];
}

function stripPort(host: string): string {
  // IPv6 hosts are bracketed; leave them alone. Otherwise strip ":port".
  if (host.startsWith("[")) return host;
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

function subdomainSlug(hostname: string, rootDomains: string[]): string | null {
  for (const root of rootDomains) {
    const suffix = `.${root}`;
    if (hostname.endsWith(suffix)) {
      const label = hostname.slice(0, -suffix.length);
      // Only a single, non-empty label counts (e.g. "demo", not "a.b").
      if (label && !label.includes(".") && label !== "www") return label;
    }
  }
  return null;
}

/**
 * Resolve the active tenant, or `null` if none matches / the tenant is disabled.
 *
 * Precedence:
 *   1. Exact `host` match (custom domain).
 *   2. Subdomain label under a configured root domain.
 *   3. Explicit `?t=<slug>` override.
 *
 * Disabled tenants (`disabledAt != null`) never resolve.
 */
export async function resolveTenant(
  input: ResolveTenantInput,
  deps: ResolveTenantDeps,
): Promise<ResolvedTenant | null> {
  const rootDomains =
    deps.rootDomains ??
    (process.env.APP_ROOT_DOMAINS?.split(",")
      .map((d) => d.trim())
      .filter(Boolean) ??
      []);

  const select = {
    id: true,
    slug: true,
    displayName: true,
    host: true,
  } as const;

  const hostname = input.host ? stripPort(input.host.trim()) : null;

  // 1. Custom domain — exact host match.
  if (hostname) {
    const byHost = await deps.prisma.tenant.findFirst({
      where: { host: hostname, disabledAt: null },
      select,
    });
    if (byHost) return byHost;

    // 2. Subdomain label under a known root domain.
    const label = subdomainSlug(hostname, rootDomains);
    if (label) {
      const bySubdomain = await deps.prisma.tenant.findFirst({
        where: { slug: label, disabledAt: null },
        select,
      });
      if (bySubdomain) return bySubdomain;
    }
  }

  // 3. Explicit ?t=<slug> override.
  if (input.slug) {
    const bySlug = await deps.prisma.tenant.findFirst({
      where: { slug: input.slug.trim(), disabledAt: null },
      select,
    });
    if (bySlug) return bySlug;
  }

  return null;
}

/**
 * Live-request wrapper: read the host from `headers()` and the optional `?t=`
 * override, then resolve. Dynamically imports server-only Next request APIs so
 * this module stays unit-testable outside a request scope.
 */
export async function resolveTenantFromRequest(
  slugOverride?: string | null,
): Promise<ResolvedTenant | null> {
  const [{ headers }, { prisma }] = await Promise.all([
    import("next/headers"),
    import("@/server/db"),
  ]);
  const h = await headers();
  const host = h.get("host");
  return resolveTenant({ host, slug: slugOverride ?? null }, { prisma });
}
