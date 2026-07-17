import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

import TenantThemeStyle from "@/components/theme/TenantThemeStyle";

/**
 * Inter, self-hosted via next/font (BRAND.md §3). next/font downloads the font
 * files at build time and serves them from our own origin — no runtime request
 * to Google, which keeps the font-src CSP tight and avoids a third-party
 * privacy leak. Exposed as the `--font-inter` CSS variable consumed by
 * `--font-sans` in globals.css.
 */
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: {
    default: "Back2You",
    template: "%s · Back2You",
  },
  description:
    "Back2You — multi-tenant, white-label lost-and-found management platform.",
  applicationName: "Back2You",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Back2You" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#003d9b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // respect device safe areas (notch) in the native shell
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        {/*
          Material Symbols Outlined (BRAND.md §3/§6). Stylesheet link is
          acceptable for the MVP; a later issue should self-host the icon font
          and drop the Google Fonts hosts from the CSP (see next.config.ts).
        */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font, @next/next/google-font-display --
            App Router loads this globally from the root layout, not per-page, so
            no-page-custom-font (a legacy pages/_document rule) is a false positive.
            `display=block` is the correct choice for an ICON font: it prevents the
            ligature text (e.g. "inventory_2") from flashing before the glyph loads,
            which the generic google-font-display heuristic doesn't account for. */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=block"
        />
        {/*
          Per-tenant white-label theme (BRAND.md §8, issue #15). Resolved by host
          and injected LAST so its :root overrides win over globals.css. Renders
          nothing for the reference theme; fails silent on any error.
        */}
        <TenantThemeStyle />
      </head>
      <body>{children}</body>
    </html>
  );
}
