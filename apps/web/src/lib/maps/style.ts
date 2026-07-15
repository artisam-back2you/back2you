import { env } from "@/lib/env";

/**
 * Map tile provider abstraction (SPEC §14 "Map tiles", issue #7).
 *
 * The provider + public tile key are read from `NEXT_PUBLIC_*` env (client-side;
 * the key is inherently visible to a browser map — it is a publishable token,
 * not a server secret). The style URL is fetched by MapLibre in the browser, so
 * the provider hosts are what the CSP `connect-src`/`img-src` must allow
 * (see `next.config.ts`, kept in lockstep with `MAP_PROVIDER_HOSTS`).
 *
 * When no key is configured we return a self-contained fallback style (a neutral
 * background layer, no external source) so dev/build/preview work WITHOUT any
 * provider account — the map still pans/zooms and accepts pin-drops.
 */

/** Provider tile hosts that the CSP must allow. Keep in sync with next.config.ts. */
export const MAP_PROVIDER_HOSTS = {
  maptiler: "https://api.maptiler.com",
  protomaps: "https://api.protomaps.com",
} as const;

/**
 * A minimal, dependency-free MapLibre style: one background layer, no sources,
 * no network. Typed loosely (`unknown`) here so this shared module need not
 * import maplibre-gl; MapView casts it to `StyleSpecification`.
 */
export const FALLBACK_STYLE = {
  version: 8,
  name: "back2you-neutral",
  sources: {},
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#dfe8ff" },
    },
  ],
  glyphs: undefined,
} as const;

export interface ResolvedMapStyle {
  /** Either a provider style-URL string, or the inline fallback style object. */
  style: string | typeof FALLBACK_STYLE;
  /** True when a real tile provider is configured (vs. the neutral fallback). */
  hasTiles: boolean;
  provider: "maptiler" | "protomaps" | "none";
}

/** Resolve the active map style from public env (client-safe). */
export function resolveMapStyle(): ResolvedMapStyle {
  const provider = env.NEXT_PUBLIC_MAP_TILE_PROVIDER;
  const key = env.NEXT_PUBLIC_MAP_TILE_KEY;

  if (provider === "maptiler" && key) {
    return {
      style: `${MAP_PROVIDER_HOSTS.maptiler}/maps/streets-v2/style.json?key=${encodeURIComponent(key)}`,
      hasTiles: true,
      provider,
    };
  }
  if (provider === "protomaps" && key) {
    return {
      style: `${MAP_PROVIDER_HOSTS.protomaps}/styles/v5/light/en.json?key=${encodeURIComponent(key)}`,
      hasTiles: true,
      provider,
    };
  }
  return { style: FALLBACK_STYLE, hasTiles: false, provider: "none" };
}

/** Build a provider-neutral "Open in Maps" deep link for a coordinate. */
export function openInMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}
