import type { NextConfig } from "next";

import { SECURITY_HEADERS } from "./src/lib/security/csp";

/**
 * Security headers + CSP live in `src/lib/security/csp.ts` (issue #19) — the
 * single source of truth shared with app code (map hosts) and enforced by tests,
 * so the CSP can't drift from the map-provider allowlist. See that file for the
 * scope notes on `style-src 'unsafe-inline'` and the Google Font hosts.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // SSRF-hardening: no remote image hosts are trusted by default. Item photos
  // are served from object storage via presigned/CDN URLs (see AGENT.md §4/§12);
  // add the specific storage host here (and only that host) when wired up.
  images: {
    remotePatterns: [],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...SECURITY_HEADERS],
      },
    ];
  },
};

export default nextConfig;
