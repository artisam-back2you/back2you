import { resolveTenantFromRequest } from "@/lib/tenant";

/**
 * PWA web manifest (issue #18), TEMPLATED per tenant: the installed-app name +
 * theme come from the tenant resolved by Host (white-label). Served dynamically
 * because the name varies by host. Icons are supplied per tenant branding, so
 * they're intentionally omitted from the base manifest.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  // Resolves the tenant by Host (production white-label); `?t=slug` is honored too
  // for local/dev preview.
  const slug = new URL(req.url).searchParams.get("t");
  const tenant = await resolveTenantFromRequest(slug).catch(() => null);
  const name = tenant?.displayName ?? "Back2You";
  const manifest = {
    name,
    short_name: name.length > 12 ? name.slice(0, 12) : name,
    description: "Lost & found — search, log found items, and register trackers.",
    start_url: "/m",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#003d9b",
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json" },
  });
}
