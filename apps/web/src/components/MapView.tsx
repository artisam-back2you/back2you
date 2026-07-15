"use client";

import maplibregl, {
  type Map as MapLibreMap,
  type Marker as MapLibreMarker,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";

import {
  FALLBACK_STYLE,
  openInMapsUrl,
  resolveMapStyle,
} from "@/lib/maps/style";

/**
 * Reusable MapLibre GL map (BRAND §5 "Map surface"). CLIENT-ONLY — maplibre-gl
 * touches `window`/`document` and spins a Web Worker, so this module must be
 * loaded via `next/dynamic(..., { ssr: false })` (see LocationsManager). The
 * tile provider is resolved from public env; with no key it degrades to a
 * neutral self-contained style so dev/build work without a provider account.
 *
 * Features:
 *   - pin-drop: click the map to capture lat/lng via `onPick`;
 *   - markers for existing locations, selectable via `onSelectMarker`;
 *   - a floating glass info panel (bottom-left) with an "Open in Maps" action;
 *   - respects `prefers-reduced-motion` (no camera fly animation).
 */

export interface MapViewMarker {
  id: string;
  latitude: number;
  longitude: number;
  name: string;
}

export interface MapPanel {
  title: string;
  subtitle?: string | null;
  latitude: number;
  longitude: number;
}

export interface MapViewProps {
  markers?: MapViewMarker[];
  draft?: { latitude: number; longitude: number } | null;
  selectedId?: string | null;
  onSelectMarker?: (id: string) => void;
  onPick?: (coords: { latitude: number; longitude: number }) => void;
  panel?: MapPanel | null;
  center?: { latitude: number; longitude: number };
  zoom?: number;
  className?: string;
  ariaLabel?: string;
}

const DEFAULT_CENTER = { latitude: 14.5995, longitude: 120.9842 }; // Manila
const DEFAULT_ZOOM = 12;

const PIN_COLORS = {
  location: "#003d9b", // primary
  selected: "#a33500", // tertiary-container
  draft: "#006c47", // secondary
} as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Build a styled pin element (Material Symbols glyph loaded globally). */
function makePin(color: string, label: string): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", label);
  el.style.cssText =
    "background:none;border:none;padding:0;margin:0;cursor:pointer;line-height:0;display:block;";
  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.textContent = "location_on";
  icon.style.cssText = `font-size:34px;color:${color};filter:drop-shadow(0 1px 1px rgba(0,0,0,0.35));`;
  el.appendChild(icon);
  return el;
}

export default function MapView({
  markers = [],
  draft = null,
  selectedId = null,
  onSelectMarker,
  onPick,
  panel = null,
  center = DEFAULT_CENTER,
  zoom = DEFAULT_ZOOM,
  className,
  ariaLabel = "Location map",
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerObjs = useRef<Map<string, MapLibreMarker>>(new Map());
  const draftMarker = useRef<MapLibreMarker | null>(null);
  const readyRef = useRef(false);

  // Keep the latest callbacks without re-initialising the map. Updated in an
  // effect (never during render) so the map's stable handlers always call the
  // freshest props.
  const onPickRef = useRef(onPick);
  const onSelectRef = useRef(onSelectMarker);
  useEffect(() => {
    onPickRef.current = onPick;
    onSelectRef.current = onSelectMarker;
  });

  // ── Initialise the map once ────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const resolved = resolveMapStyle();
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: (resolved.style === FALLBACK_STYLE
        ? (FALLBACK_STYLE as unknown as StyleSpecification)
        : (resolved.style as string)) as string | StyleSpecification,
      center: [center.longitude, center.latitude],
      zoom,
      attributionControl: resolved.hasTiles ? undefined : false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));

    map.on("click", (e) => {
      onPickRef.current?.({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
    });

    map.on("load", () => {
      readyRef.current = true;
    });

    mapRef.current = map;
    const markersAtInit = markerObjs.current;
    return () => {
      map.remove();
      mapRef.current = null;
      markersAtInit.clear();
      draftMarker.current = null;
      readyRef.current = false;
    };
    // Intentionally run once; live props are synced in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Sync existing-location markers ─────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const seen = new Set<string>();
    for (const m of markers) {
      seen.add(m.id);
      const color =
        m.id === selectedId ? PIN_COLORS.selected : PIN_COLORS.location;
      const existing = markerObjs.current.get(m.id);
      if (existing) {
        existing.setLngLat([m.longitude, m.latitude]);
        // Recolor the glyph in place (element is our pin button).
        const icon = existing.getElement().querySelector("span");
        if (icon) (icon as HTMLElement).style.color = color;
      } else {
        const el = makePin(color, `Location: ${m.name}`);
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectRef.current?.(m.id);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
          .setLngLat([m.longitude, m.latitude])
          .addTo(map);
        markerObjs.current.set(m.id, marker);
      }
    }
    // Remove markers no longer present.
    for (const [id, marker] of markerObjs.current) {
      if (!seen.has(id)) {
        marker.remove();
        markerObjs.current.delete(id);
      }
    }
  }, [markers, selectedId]);

  // ── Sync the draft (pin-drop) marker ───────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!draft) {
      draftMarker.current?.remove();
      draftMarker.current = null;
      return;
    }
    if (draftMarker.current) {
      draftMarker.current.setLngLat([draft.longitude, draft.latitude]);
    } else {
      const el = makePin(PIN_COLORS.draft, "New location pin");
      draftMarker.current = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
      })
        .setLngLat([draft.longitude, draft.latitude])
        .addTo(map);
    }
  }, [draft]);

  // ── Pan to the active point (selected marker or draft) ─────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panel) return;
    map.easeTo({
      center: [panel.longitude, panel.latitude],
      duration: prefersReducedMotion() ? 0 : 600,
    });
  }, [panel]);

  return (
    <div
      className={
        className ??
        "relative h-[420px] w-full overflow-hidden rounded-2xl border border-outline-variant"
      }
    >
      <div
        ref={containerRef}
        role="application"
        aria-label={ariaLabel}
        className="h-full w-full"
      />

      {panel ? (
        <div
          className="pointer-events-auto absolute bottom-4 left-4 z-10 max-w-[min(20rem,calc(100%-2rem))] rounded-xl border border-outline-variant/60 bg-surface-container-lowest/75 p-4 shadow-xl backdrop-blur-md supports-[backdrop-filter]:bg-surface-container-lowest/60"
          role="group"
          aria-label="Selected location"
        >
          <p className="flex items-center gap-1.5 text-sm font-semibold text-on-surface">
            <span
              className="material-symbols-outlined text-[18px] text-primary"
              aria-hidden
            >
              location_on
            </span>
            {panel.title}
          </p>
          {panel.subtitle ? (
            <p className="mt-1 text-xs text-on-surface-variant">
              {panel.subtitle}
            </p>
          ) : null}
          <p className="mt-1 font-mono text-[11px] text-on-surface-variant">
            {panel.latitude.toFixed(5)}, {panel.longitude.toFixed(5)}
          </p>
          <a
            href={openInMapsUrl(panel.latitude, panel.longitude)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary transition-all active:scale-95"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden>
              open_in_new
            </span>
            Open in Maps
          </a>
        </div>
      ) : null}
    </div>
  );
}
