"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { uploadAndAttachPhoto, validateImageFile } from "@/lib/photo-upload";

/**
 * "Log Found Item" form (SPEC §8.2 `/inventory/new`): name, category, location
 * (pinned via the Locations page), date found, notes, and ≥1 photo. On submit it
 * creates the item through `/api/items`, then uploads each staged photo
 * (presign → PUT → attach; first photo becomes primary), then routes to the new
 * item's detail page. All authorization + validation is enforced server-side.
 */

interface LocationOption {
  id: string;
  name: string;
}

interface StagedPhoto {
  file: File;
  previewUrl: string;
}

function todayInputValue(): string {
  // yyyy-mm-dd in local time for the <input type="date"> default.
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}

export default function LogItemForm() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [locationId, setLocationId] = useState("");
  const [foundDate, setFoundDate] = useState(todayInputValue());
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<StagedPhoto[]>([]);

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/locations", { cache: "no-store" });
        const json = await res.json();
        if (active && res.ok) setLocations((json.data ?? []) as LocationOption[]);
      } catch {
        /* locations are optional — a fetch failure just leaves the select empty */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Revoke object URLs on unmount to avoid leaking blobs.
  useEffect(() => {
    return () => {
      photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addFiles(files: FileList | null) {
    if (!files) return;
    setError(null);
    const next: StagedPhoto[] = [];
    for (const file of Array.from(files)) {
      const err = validateImageFile(file);
      if (err) {
        setError(err);
        continue;
      }
      next.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    if (next.length) setPhotos((prev) => [...prev, ...next]);
    if (fileInput.current) fileInput.current.value = "";
  }

  function removePhoto(index: number) {
    setPhotos((prev) => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setWarning(null);

    if (name.trim() === "" || category.trim() === "") {
      setError("Name and category are required.");
      return;
    }
    if (photos.length === 0) {
      setError("Add at least one photo of the found item.");
      return;
    }

    setBusy(true);
    try {
      // 1. Create the item.
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          category: category.trim(),
          foundAt: new Date(`${foundDate}T00:00:00`).toISOString(),
          ...(locationId ? { locationId } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not create the item.");
        return;
      }
      const itemId = json.data.id as string;

      // 2. Upload photos (first is primary). Item already exists, so a photo
      //    failure is a non-fatal warning — we still route to the detail page.
      let failures = 0;
      for (let i = 0; i < photos.length; i += 1) {
        const r = await uploadAndAttachPhoto(itemId, photos[i]!.file, {
          isPrimary: i === 0,
        });
        if (!r.ok) failures += 1;
      }

      if (failures > 0) {
        setWarning(
          `Item created, but ${failures} photo${failures === 1 ? "" : "s"} failed to upload. You can retry from the item page.`,
        );
      }

      router.push(`/inventory/${itemId}`);
    } catch {
      setError("Could not create the item.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop">
      <header className="flex items-center gap-stack-md">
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
          <h1 className="text-2xl font-bold tracking-tight text-on-surface">
            Log Found Item
          </h1>
          <p className="mt-stack-sm text-sm text-on-surface-variant">
            Record a newly found item so it can be matched and returned.
          </p>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-error/40 bg-error-container px-4 py-3 text-sm font-medium text-on-error-container"
        >
          {error}
        </div>
      ) : null}
      {warning ? (
        <div
          role="status"
          className="rounded-xl border border-tertiary/40 bg-status-pending-bg px-4 py-3 text-sm font-medium text-status-pending-text"
        >
          {warning}
        </div>
      ) : null}

      <form
        onSubmit={submit}
        className="flex flex-col gap-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6"
      >
        <div className="grid gap-stack-md sm:grid-cols-2">
          <label className="flex flex-col gap-stack-sm text-sm sm:col-span-2">
            <span className="font-medium text-on-surface-variant">
              Item name <span className="text-error">*</span>
            </span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={160}
              placeholder="e.g. Blue North Face backpack"
              className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-stack-sm text-sm">
            <span className="font-medium text-on-surface-variant">
              Category <span className="text-error">*</span>
            </span>
            <input
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              maxLength={80}
              placeholder="e.g. Bag, Electronics, Keys"
              className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-stack-sm text-sm">
            <span className="font-medium text-on-surface-variant">Date found</span>
            <input
              type="date"
              value={foundDate}
              max={todayInputValue()}
              onChange={(e) => setFoundDate(e.target.value)}
              className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-stack-sm text-sm sm:col-span-2">
            <span className="font-medium text-on-surface-variant">
              Location{" "}
              <span className="text-on-surface-variant/70">
                (manage pins on the{" "}
                <Link href="/locations" className="text-primary hover:underline">
                  Locations
                </Link>{" "}
                page)
              </span>
            </span>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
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

          <label className="flex flex-col gap-stack-sm text-sm sm:col-span-2">
            <span className="font-medium text-on-surface-variant">Notes</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              placeholder="Distinguishing details, where exactly it was found, etc."
              className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:ring-2 focus:ring-primary focus:outline-none"
            />
          </label>
        </div>

        {/* ── Photos ──────────────────────────────────────────────── */}
        <div className="flex flex-col gap-stack-md">
          <span className="text-sm font-medium text-on-surface-variant">
            Photos <span className="text-error">*</span>
          </span>
          <div className="grid grid-cols-3 gap-stack-md sm:grid-cols-4">
            {photos.map((p, i) => (
              <div
                key={p.previewUrl}
                className="group relative aspect-square overflow-hidden rounded-xl border border-outline-variant bg-surface-container"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, not a remote asset */}
                <img
                  src={p.previewUrl}
                  alt={`Selected photo ${i + 1}`}
                  className="size-full object-cover"
                />
                {i === 0 ? (
                  <span className="absolute left-1 top-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase text-on-primary">
                    Primary
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => removePhoto(i)}
                  className="absolute right-1 top-1 rounded-full bg-inverse-surface/70 p-1 text-inverse-on-surface transition-all hover:bg-error active:scale-95"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden>
                    close
                  </span>
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-outline-variant text-on-surface-variant transition-all hover:border-primary hover:text-primary active:scale-95"
            >
              <span className="material-symbols-outlined" aria-hidden>
                add_a_photo
              </span>
              <span className="text-[11px] font-medium">Add photo</span>
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
          <p className="text-xs text-on-surface-variant">
            JPEG, PNG, or WebP up to 10 MB each. The first photo is the primary
            image used for matching.
          </p>
        </div>

        <div className="flex items-center justify-end gap-stack-md">
          <Link
            href="/inventory"
            className="rounded-full border border-outline-variant px-gutter py-stack-md text-sm font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-base rounded-full bg-primary px-gutter py-stack-md text-sm font-semibold text-on-primary shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Log item"}
          </button>
        </div>
      </form>
    </div>
  );
}
