import "server-only";

import { buildTenantStyle } from "@/lib/theme";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { getTenantBranding } from "@/server/services/branding-cache";

/**
 * Per-tenant theme injection (BRAND.md §8, issue #15). A server component in the
 * root <head>: it resolves the active tenant from the request host, reads that
 * tenant's branding (Redis-cached), and emits a scoped `:root { … }` <style> that
 * overrides ONLY the whitelisted MD3 source-color variables (+ optional font).
 * Neutrals/surfaces/radius/spacing stay on the reference theme in globals.css.
 *
 * Fails silent by design: no tenant, no custom branding, or any resolution error
 * → render nothing, and the reference theme shows through. A branding problem
 * must never break a page (AGENT.md §0.4). The emitted CSS is injection-proof —
 * `buildTenantStyle`/`themeToCss` only ever emit whitelisted keys + validated
 * hex, so `dangerouslySetInnerHTML` here cannot break out of the declaration.
 */
export default async function TenantThemeStyle() {
  let css = "";
  try {
    const tenant = await resolveTenantFromRequest();
    if (!tenant) return null;
    const branding = await getTenantBranding(tenant.id);
    if (!branding) return null;
    css = buildTenantStyle({
      brandColors: branding.brandColors,
      fontFamily: branding.fontFamily,
    });
  } catch {
    return null; // resolution/DB hiccup — fall back to the reference theme
  }

  if (!css) return null;
  return <style data-tenant-theme dangerouslySetInnerHTML={{ __html: css }} />;
}
