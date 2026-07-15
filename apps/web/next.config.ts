import type { NextConfig } from "next";

/**
 * Content-Security-Policy (MVP baseline).
 *
 * NOTE: Inter is self-hosted via `next/font` so it needs no external host.
 * Material Symbols is currently pulled from Google Fonts (see app/layout.tsx),
 * which is why `fonts.googleapis.com` (stylesheet) and `fonts.gstatic.com`
 * (font files) are allow-listed below. A later issue should self-host the icon
 * font and remove these two hosts, tightening the CSP further.
 *
 * `'unsafe-inline'` for style-src is required by Tailwind v4 / next/font inline
 * styles; scripts stay on `'self'`. Tighten with per-request nonces post-MVP.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "script-src 'self'",
  "connect-src 'self'",
  "upgrade-insecure-requests",
]
  .join("; ")
  .concat(";");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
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
];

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
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
