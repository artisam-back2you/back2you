"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { MapPanel, MapViewMarker } from "@/components/MapView";

/**
 * Locations management surface (SPEC §8.2 `/locations`, BRAND §5 Map surface).
 *
 * Client component: lists the tenant's locations, and lets Staff create/edit
 * them — capturing lat/lng by dropping a pin on the map. All persistence goes
 * through the tenant-scoped, audited `/api/locations` endpoints; authorization
 * lives server-side in the DAL. The map is loaded client-only (maplibre-gl is
 * not SSR-safe) via `next/dynamic({ ssr: false })`.
 */

const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] w-full items-center justify-center rounded-2xl border border-outline-variant bg-surface-container-low text-sm text-on-surface-variant">
      Loading map…
    </div>
  ),
});

interface LocationRow {
  id: string;
  name: string;
  description: string | null;
  building: string | null;
  room: string | null;
  latitude: number | null;
  longitude: number | null;
}

type Mode = "idle" | "create" | "edit";

interface FormState {
  id?: string;
  name: string;
  description: string;
  building: string;
  room: string;
  latitude?: number;
  longitude?: number;
}

const EMPTY_FORM: FormState = {
  name: "",
  description: "",
  building: "",
  room: "",
};

function subtitleOf(l: {
  building?: string | null;
  room?: string | null;
}): string | null {
  const parts = [l.building, l.room].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Fetch the tenant's locations. Pure (no React state) so it is reusable. */
async function fetchLocations(): Promise<{
  ok: boolean;
  data?: LocationRow[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/locations", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error?.message ?? "Failed to load locations.",
      };
    }
    return { ok: true, data: (json.data ?? []) as LocationRow[] };
  } catch {
    return { ok: false, error: "Failed to load locations." };
  }
}

export default function LocationsManager() {
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [mode, setMode] = useState<Mode>("idle");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  const editing = mode !== "idle";

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const r = await fetchLocations();
    if (r.ok) {
      setLocations(r.data ?? []);
    } else {
      setError(r.error ?? "Failed to load locations.");
      setLocations([]);
    }
    setLoading(false);
  }, []);

  // Initial load: the async body awaits BEFORE any setState (no synchronous
  // state update inside the effect), and an `active` flag guards unmount.
  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await fetchLocations();
      if (!active) return;
      if (r.ok) setLocations(r.data ?? []);
      else setError(r.error ?? "Failed to load locations.");
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const startCreate = () => {
    setMode("create");
    setForm(EMPTY_FORM);
    setDraft(null);
    setSelectedId(null);
  };

  const startEdit = (l: LocationRow) => {
    setMode("edit");
    setForm({
      id: l.id,
      name: l.name,
      description: l.description ?? "",
      building: l.building ?? "",
      room: l.room ?? "",
      latitude: l.latitude ?? undefined,
      longitude: l.longitude ?? undefined,
    });
    setSelectedId(l.id);
    setDraft(
      l.latitude != null && l.longitude != null
        ? { latitude: l.latitude, longitude: l.longitude }
        : null,
    );
  };

  const cancel = () => {
    setMode("idle");
    setForm(EMPTY_FORM);
    setDraft(null);
  };

  // Pin-drop: only capture coordinates while creating/editing.
  const handlePick = useCallback(
    (coords: { latitude: number; longitude: number }) => {
      setMode((m) => {
        if (m === "idle") return m;
        setDraft(coords);
        setForm((f) => ({
          ...f,
          latitude: coords.latitude,
          longitude: coords.longitude,
        }));
        return m;
      });
    },
    [],
  );

  const handleSelectMarker = useCallback(
    (id: string) => {
      if (editing) return;
      setSelectedId(id);
    },
    [editing],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description,
      building: form.building,
      room: form.room,
    };
    if (form.latitude !== undefined && form.longitude !== undefined) {
      payload.latitude = form.latitude;
      payload.longitude = form.longitude;
    }

    const url =
      mode === "edit" && form.id
        ? `/api/locations/${form.id}`
        : "/api/locations";
    const method = mode === "edit" ? "PATCH" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not save location.");
        return;
      }
      cancel();
      await refresh();
    } catch {
      setError("Could not save location.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(l: LocationRow) {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete “${l.name}”? This cannot be undone.`)
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/locations/${l.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error?.message ?? "Could not delete location.");
        return;
      }
      if (selectedId === l.id) setSelectedId(null);
      await refresh();
    } catch {
      setError("Could not delete location.");
    } finally {
      setBusy(false);
    }
  }

  const markers: MapViewMarker[] = useMemo(
    () =>
      locations
        .filter((l) => l.latitude != null && l.longitude != null)
        .map((l) => ({
          id: l.id,
          name: l.name,
          latitude: l.latitude as number,
          longitude: l.longitude as number,
        })),
    [locations],
  );

  const panel: MapPanel | null = useMemo(() => {
    if (editing && draft) {
      return {
        title: form.name.trim() || "New location",
        subtitle: subtitleOf(form),
        latitude: draft.latitude,
        longitude: draft.longitude,
      };
    }
    if (selectedId) {
      const l = locations.find((x) => x.id === selectedId);
      if (l && l.latitude != null && l.longitude != null) {
        return {
          title: l.name,
          subtitle: subtitleOf(l),
          latitude: l.latitude,
          longitude: l.longitude,
        };
      }
    }
    return null;
  }, [editing, draft, form, selectedId, locations]);

  const mapCenter =
    panel != null
      ? { latitude: panel.latitude, longitude: panel.longitude }
      : markers[0]
        ? { latitude: markers[0].latitude, longitude: markers[0].longitude }
        : undefined;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex flex-wrap items-center justify-between gap-stack-md">
        <div>
          <h1 className="flex items-center gap-base text-2xl font-bold tracking-tight text-on-surface">
            <span className="material-symbols-outlined text-primary" aria-hidden>
              location_on
            </span>
            Locations
          </h1>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            Manage the places where items are found and stored. Drop a pin to
            capture coordinates.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95"
        >
          <span className="material-symbols-outlined text-base" aria-hidden>
            add_circle
          </span>
          Add Location
        </button>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-gutter lg:grid-cols-[1fr_minmax(360px,1.1fr)]">
        {/* ── List ──────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest">
          {loading ? (
            <p className="p-6 text-sm text-on-surface-variant">Loading…</p>
          ) : locations.length === 0 ? (
            <div className="flex flex-col items-center gap-stack-md p-10 text-center">
              <span
                className="material-symbols-outlined text-4xl text-outline"
                aria-hidden
              >
                location_off
              </span>
              <p className="text-sm text-on-surface-variant">
                No locations yet. Add your first one to start pinning items.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container text-[11px] uppercase tracking-wide text-on-surface-variant">
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Building / Room</th>
                  <th className="px-4 py-3 font-semibold">Pin</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {locations.map((l) => {
                  const hasPin = l.latitude != null && l.longitude != null;
                  return (
                    <tr
                      key={l.id}
                      onClick={() => setSelectedId(l.id)}
                      className={`cursor-pointer transition-all hover:bg-background ${
                        selectedId === l.id ? "bg-primary-container/10" : ""
                      }`}
                    >
                      <td className="px-4 py-3">
                        <span className="font-semibold text-on-surface">
                          {l.name}
                        </span>
                        {l.description ? (
                          <span className="block text-xs text-on-surface-variant">
                            {l.description}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-on-surface-variant">
                        {subtitleOf(l) ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        {hasPin ? (
                          <span className="inline-flex items-center gap-1 rounded bg-status-available-bg px-2 py-1 text-[10px] font-bold uppercase text-status-available-text">
                            <span
                              className="material-symbols-outlined text-[14px]"
                              aria-hidden
                            >
                              check_circle
                            </span>
                            Pinned
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold uppercase text-outline">
                            No pin
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Edit ${l.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              startEdit(l);
                            }}
                            className="rounded-full p-2 transition-all hover:bg-surface-container active:scale-95"
                          >
                            <span
                              className="material-symbols-outlined text-[18px] text-on-surface-variant"
                              aria-hidden
                            >
                              edit
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${l.name}`}
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void remove(l);
                            }}
                            className="rounded-full p-2 transition-all hover:bg-error-container active:scale-95 disabled:opacity-50"
                          >
                            <span
                              className="material-symbols-outlined text-[18px] text-error"
                              aria-hidden
                            >
                              delete
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {/* ── Map ───────────────────────────────────────────────── */}
        <section className="flex flex-col gap-stack-md">
          <MapView
            markers={markers}
            draft={draft}
            selectedId={selectedId}
            onSelectMarker={handleSelectMarker}
            onPick={handlePick}
            panel={panel}
            center={mapCenter}
          />
          {editing ? (
            <p className="text-xs text-on-surface-variant">
              <span
                className="material-symbols-outlined align-middle text-[14px] text-primary"
                aria-hidden
              >
                touch_app
              </span>{" "}
              Click the map to drop a pin and capture coordinates.
            </p>
          ) : null}
        </section>
      </div>

      {/* ── Create / edit form ──────────────────────────────────── */}
      {editing ? (
        <form
          onSubmit={submit}
          className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6"
        >
          <h2 className="text-lg font-semibold text-on-surface">
            {mode === "edit" ? "Edit location" : "New location"}
          </h2>
          <div className="mt-stack-md grid gap-stack-md sm:grid-cols-2">
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">
                Name <span className="text-error">*</span>
              </span>
              <input
                required
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">
                Building
              </span>
              <input
                value={form.building}
                onChange={(e) =>
                  setForm((f) => ({ ...f, building: e.target.value }))
                }
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Room</span>
              <input
                value={form.room}
                onChange={(e) =>
                  setForm((f) => ({ ...f, room: e.target.value }))
                }
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">
                Coordinates
              </span>
              <input
                readOnly
                value={
                  form.latitude !== undefined && form.longitude !== undefined
                    ? `${form.latitude.toFixed(5)}, ${form.longitude.toFixed(5)}`
                    : "Click the map to set a pin"
                }
                className="rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-mono text-xs text-on-surface-variant"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm sm:col-span-2">
              <span className="font-medium text-on-surface-variant">
                Description
              </span>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
          </div>
          <div className="mt-stack-md flex items-center justify-end gap-stack-md">
            <button
              type="button"
              onClick={cancel}
              className="rounded-full border border-outline-variant px-gutter py-stack-md text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || form.name.trim() === ""}
              className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50"
            >
              {busy ? "Saving…" : mode === "edit" ? "Save changes" : "Create"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
