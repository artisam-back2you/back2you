/**
 * Content-Security-Policy + security headers — the SINGLE source of truth
 * (issue #19; SPEC §11, AGENT.md §4/§15). Dependency-free (no `env` import) so it
 * is imported by BOTH `next.config.ts` (build-time) and app code (`maps/style.ts`,
 * tests) — structurally eliminating the CSP↔map-host drift that was previously
 * kept in sync by a comment only.
 *
 * Scope note (#19): `style-src 'unsafe-inline'` is deliberately RETAINED — it is
 * load-bearing for the tenant theme `<style>` injection (#15), React `style={{}}`
 * attribute styles, and Tailwind v4 / next/font inline styles. Dropping it needs
 * per-request nonce plumbing AND a refactor of attribute styles (which can't be
 * nonce'd) — tracked as a follow-up. `script-src` stays `'self'` (no
 * unsafe-inline/eval). Self-hosting Material Symbols to drop the Google Font
 * hosts is likewise a separate font issue.
 */

/** Map tile provider hosts — the ONE definition CSP and the map style share. */
export const MAP_PROVIDER_HOSTS = {
  maptiler: "https://api.maptiler.com",
  protomaps: "https://api.protomaps.com",
} as const;

/** Google Font hosts for Material Symbols (until self-hosted — see scope note). */
export const GOOGLE_FONT_HOSTS = {
  style: "https://fonts.googleapis.com",
  font: "https://fonts.gstatic.com",
} as const;

const mapHosts = Object.values(MAP_PROVIDER_HOSTS).join(" ");

/** Build the CSP header value. */
export function buildContentSecurityPolicy(): string {
  return (
    [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      `img-src 'self' data: blob: ${mapHosts}`,
      `font-src 'self' ${GOOGLE_FONT_HOSTS.font}`,
      `style-src 'self' 'unsafe-inline' ${GOOGLE_FONT_HOSTS.style}`,
      "script-src 'self'",
      "worker-src 'self' blob:",
      `connect-src 'self' ${mapHosts}`,
      "upgrade-insecure-requests",
    ]
      .join("; ")
      .concat(";")
  );
}

/** The full security-header set applied to every response in `next.config.ts`. */
export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "Content-Security-Policy", value: buildContentSecurityPolicy() },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), browsing-topics=()",
  },
  // Cross-origin isolation hardening (#19). COOP severs the opener relationship
  // (blocks cross-window attacks / XS-Leaks); CORP prevents other origins from
  // embedding our responses as a resource. COEP is intentionally omitted — it
  // would break the cross-origin map tiles / Google-hosted icon font.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];
