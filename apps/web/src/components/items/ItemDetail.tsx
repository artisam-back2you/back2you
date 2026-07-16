"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import StatusPill from "@/components/items/StatusPill";
import {
  ITEM_STATUS_LABELS,
  allowedTransitions,
  isItemStatus,
  type ItemStatusValue,
} from "@/lib/item-status";
import { uploadAndAttachPhoto } from "@/lib/photo-upload";

/**
 * Item detail / edit surface (SPEC §8.2 `/inventory/[id]`): multi-photo gallery
 * with set-primary / remove / add, per-photo embedding status, inline field
 * editing, the SPEC §5.1 status-transition control, and the Admin-only archive
 * action. Every mutation goes through the tenant-scoped, audited API; the status
 * dropdown only OFFERS legal transitions (the DAL still enforces them).
 */

interface Photo {
  id: string;
  url: string | null;
  isPrimary: boolean;
  embeddedAt: string | null;
  contentType: string;
}

interface ItemData {
  id: string;
  name: string;
  description: string | null;
  category: string;
  status: string;
  locationId: string | null;
  foundAt: string;
  metadata: Record<string, unknown> | null;
}

interface LocationOption {
  id: string;
  name: string;
}

const dateFmt = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "long",
  day: "numeric",
});

type LoadResult =
  | { kind: "notfound" }
  | { kind: "error"; message: string }
  | { kind: "ok"; item: ItemData; photos: Photo[] };

/**
 * Pure item fetch (no React state) so it can be awaited BEFORE any setState in an
 * effect, and reused by the post-mutation refresher.
 */
async function fetchItem(itemId: string): Promise<LoadResult> {
  try {
    const res = await fetch(`/api/items/${itemId}`, { cache: "no-store" });
    if (res.status === 404) return { kind: "notfound" };
    const json = await res.json();
    if (!res.ok) {
      return {
        kind: "error",
        message: json?.error?.message ?? "Failed to load the item.",
      };
    }
    return {
      kind: "ok",
      item: json.data.item as ItemData,
      photos: (json.data.photos ?? []) as Photo[],
    };
  } catch {
    return { kind: "error", message: "Failed to load the item." };
  }
}

export default function ItemDetail({
  itemId,
  canArchive,
}: {
  itemId: string;
  canArchive: boolean;
}) {
  const router = useRouter();

  const [item, setItem] = useState<ItemData | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);

  // Editable field state (seeded from the loaded item).
  const [form, setForm] = useState({
    name: "",
    category: "",
    description: "",
    notes: "",
    locationId: "",
  });
  const [dirty, setDirty] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // `apply` maps a (pure) fetch result onto state. It is only ever called AFTER an
  // await — never synchronously in an effect body.
  const apply = useCallback((r: LoadResult) => {
    if (r.kind === "notfound") {
      setNotFound(true);
      setLoading(false);
      return;
    }
    if (r.kind === "error") {
      setError(r.message);
      setLoading(false);
      return;
    }
    const it = r.item;
    setError(null);
    setItem(it);
    setPhotos(r.photos);
    const notes =
      it.metadata && typeof it.metadata === "object"
        ? ((it.metadata as Record<string, unknown>).notes as string | undefined)
        : undefined;
    setForm({
      name: it.name,
      category: it.category,
      description: it.description ?? "",
      notes: notes ?? "",
      locationId: it.locationId ?? "",
    });
    setDirty(false);
    setLoading(false);
  }, []);

  // Reusable refresher for post-mutation reloads (called from handlers).
  const load = useCallback(async () => {
    apply(await fetchItem(itemId));
  }, [itemId, apply]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await fetchItem(itemId);
      if (active) apply(r);
    })();
    return () => {
      active = false;
    };
  }, [itemId, apply]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/locations", { cache: "no-store" });
        const json = await res.json();
        if (active && res.ok) setLocations((json.data ?? []) as LocationOption[]);
      } catch {
        /* optional */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function setField(patch: Partial<typeof form>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  async function saveFields(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          category: form.category.trim(),
          description: form.description.trim() || undefined,
          notes: form.notes.trim() || undefined,
          locationId: form.locationId ? form.locationId : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not save changes.");
        return;
      }
      await load();
    } catch {
      setError("Could not save changes.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(next: string) {
    if (!item || next === item.status) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not change status.");
        return;
      }
      await load();
    } catch {
      setError("Could not change status.");
    } finally {
      setBusy(false);
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    let failures = 0;
    for (const file of Array.from(files)) {
      const r = await uploadAndAttachPhoto(itemId, file, {
        isPrimary: photos.length === 0,
      });
      if (!r.ok) {
        failures += 1;
        setError(r.error ?? "A photo failed to upload.");
      }
    }
    if (fileInput.current) fileInput.current.value = "";
    await load();
    setBusy(false);
    if (failures === 0) setError(null);
  }

  async function setPrimary(photoId: string) {
    setBusy(true);
    try {
      await fetch(`/api/items/${itemId}/photos/${photoId}`, { method: "PATCH" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto(photoId: string) {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Remove this photo?")
    ) {
      return;
    }
    setBusy(true);
    try {
      await fetch(`/api/items/${itemId}/photos/${photoId}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Archive this item? It will be removed from active inventory.")
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error?.message ?? "Could not archive the item.");
        return;
      }
      router.push("/inventory");
    } catch {
      setError("Could not archive the item.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-container-mobile py-gutter md:px-container-desktop">
        <p className="text-sm text-on-surface-variant">Loading…</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col items-center gap-stack-md px-container-mobile py-20 text-center md:px-container-desktop">
        <span className="material-symbols-outlined text-5xl text-outline" aria-hidden>
          search_off
        </span>
        <h1 className="text-lg font-semibold text-on-surface">Item not found</h1>
        <p className="text-sm text-on-surface-variant">
          It may have been archived or belongs to another organization.
        </p>
        <Link
          href="/inventory"
          className="rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary transition-all active:scale-95"
        >
          Back to inventory
        </Link>
      </div>
    );
  }

  if (!item) return null;

  const status = item.status as ItemStatusValue;
  const nextStatuses = isItemStatus(status) ? allowedTransitions(status) : [];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      {/* ── Header ─────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-start justify-between gap-stack-md">
        <div className="flex items-center gap-stack-md">
          <Link
            href="/inventory"
            aria-label="Back to inventory"
            className="rounded-full p-2 text-on-surface-variant transition-all hover:bg-surface-container active:scale-95"
          >
            <span className="material-symbols-outlined" aria-hidden>
              arrow_back
            </span>
          </Link>
          <div>
            <div className="flex items-center gap-stack-md">
              <h1 className="text-2xl font-bold tracking-tight text-on-surface">
                {item.name}
              </h1>
              {isItemStatus(status) ? <StatusPill status={status} /> : null}
            </div>
            <p className="mt-stack-sm text-sm text-on-surface-variant">
              {item.category} · Found {dateFmt.format(new Date(item.foundAt))}
            </p>
          </div>
        </div>
        {canArchive && status !== "ARCHIVED" ? (
          <button
            type="button"
            onClick={archive}
            disabled={busy}
            className="inline-flex items-center gap-base rounded-full border border-error/40 px-4 py-2 text-sm font-semibold text-error transition-all hover:bg-error-container active:scale-95 disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              archive
            </span>
            Archive
          </button>
        ) : null}
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-gutter lg:grid-cols-[1.1fr_1fr]">
        {/* ── Photos ───────────────────────────────────────────── */}
        <section className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-on-surface">Photos</h2>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
              className="inline-flex items-center gap-base rounded-full border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden>
                add_a_photo
              </span>
              Add
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => addPhotos(e.target.files)}
            />
          </div>

          {photos.length === 0 ? (
            <div className="flex flex-col items-center gap-stack-sm rounded-xl border-2 border-dashed border-outline-variant p-8 text-center">
              <span className="material-symbols-outlined text-3xl text-outline" aria-hidden>
                image
              </span>
              <p className="text-sm text-on-surface-variant">No photos yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-stack-md sm:grid-cols-3">
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="group relative aspect-square overflow-hidden rounded-xl border border-outline-variant bg-surface-container"
                >
                  {p.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- presigned storage url (remotePatterns intentionally empty for SSRF)
                    <img
                      src={p.url}
                      alt="Item photo"
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-on-surface-variant">
                      <span className="material-symbols-outlined" aria-hidden>
                        broken_image
                      </span>
                    </div>
                  )}
                  {p.isPrimary ? (
                    <span className="absolute left-1 top-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase text-on-primary">
                      Primary
                    </span>
                  ) : null}
                  <span
                    title={p.embeddedAt ? "Indexed for matching" : "Embedding pending"}
                    className={`absolute right-1 top-1 flex size-6 items-center justify-center rounded-full ${
                      p.embeddedAt
                        ? "bg-status-returned-bg text-status-returned-text"
                        : "bg-status-pending-bg text-status-pending-text"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]" aria-hidden>
                      {p.embeddedAt ? "bolt" : "hourglass_top"}
                    </span>
                  </span>
                  <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-inverse-surface/50 p-1 opacity-0 transition-opacity group-hover:opacity-100">
                    {!p.isPrimary ? (
                      <button
                        type="button"
                        aria-label="Set as primary"
                        onClick={() => setPrimary(p.id)}
                        disabled={busy}
                        className="rounded-full bg-surface p-1 text-on-surface transition-all hover:bg-primary hover:text-on-primary active:scale-95"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden>
                          star
                        </span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label="Remove photo"
                      onClick={() => removePhoto(p.id)}
                      disabled={busy}
                      className="rounded-full bg-surface p-1 text-error transition-all hover:bg-error hover:text-on-error active:scale-95"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden>
                        delete
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-on-surface-variant">
            <span className="material-symbols-outlined align-middle text-[14px]" aria-hidden>
              bolt
            </span>{" "}
            indicates a photo indexed for image matching;{" "}
            <span className="material-symbols-outlined align-middle text-[14px]" aria-hidden>
              hourglass_top
            </span>{" "}
            means embedding is pending.
          </p>
        </section>

        {/* ── Details + status ─────────────────────────────────── */}
        <div className="flex flex-col gap-gutter">
          {/* Status control */}
          <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h2 className="text-sm font-semibold text-on-surface">Status</h2>
            <p className="mt-stack-sm text-xs text-on-surface-variant">
              Move the item through its lifecycle. Only valid transitions are
              offered.
            </p>
            <div className="mt-stack-md flex flex-wrap gap-stack-sm">
              {nextStatuses.length === 0 ? (
                <span className="text-sm text-on-surface-variant">
                  This item is archived — no further transitions.
                </span>
              ) : (
                nextStatuses.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => changeStatus(s)}
                    className="rounded-full border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface transition-all hover:border-primary hover:bg-primary-container/10 active:scale-95 disabled:opacity-50"
                  >
                    → {ITEM_STATUS_LABELS[s]}
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Editable fields */}
          <form
            onSubmit={saveFields}
            className="flex flex-col gap-stack-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-5"
          >
            <h2 className="text-sm font-semibold text-on-surface">Details</h2>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Name</span>
              <input
                value={form.name}
                onChange={(e) => setField({ name: e.target.value })}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Category</span>
              <input
                value={form.category}
                onChange={(e) => setField({ category: e.target.value })}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Location</span>
              <select
                value={form.locationId}
                onChange={(e) => setField({ locationId: e.target.value })}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              >
                <option value="">No location</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Description</span>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setField({ description: e.target.value })}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-stack-sm text-sm">
              <span className="font-medium text-on-surface-variant">Notes</span>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setField({ notes: e.target.value })}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !dirty}
                className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
