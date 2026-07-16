import {
  MAX_UPLOAD_BYTES,
  isAllowedImageType,
  type AllowedImageType,
} from "@/lib/uploads";

/**
 * Client-side photo upload flow (SPEC §10.2, issue #8). ISOMORPHIC helper (no
 * server-only import) shared by the "Log Found Item" form and the item detail
 * page. It performs the three-step secure upload:
 *
 *   1. POST /api/uploads/presign  → a short-lived presigned PUT url + headers.
 *   2. PUT the bytes straight to object storage (never through the app server).
 *   3. POST /api/items/:id/photos → create the ItemPhoto row (server re-verifies
 *      the object's magic bytes and enqueues embedding).
 *
 * The server is the authority for every check; these client-side guards just give
 * fast feedback before a request is made.
 */

export interface UploadResult {
  ok: boolean;
  photoId?: string;
  error?: string;
}

/** Fast client-side validation mirroring the server policy (`src/lib/uploads.ts`). */
export function validateImageFile(file: File): string | null {
  if (!isAllowedImageType(file.type)) {
    return "Only JPEG, PNG, or WebP images are allowed.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `Image exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.`;
  }
  if (file.size === 0) return "The selected file is empty.";
  return null;
}

/** Upload one file's bytes and attach it to an item. Returns the new photo id. */
export async function uploadAndAttachPhoto(
  itemId: string,
  file: File,
  opts: { isPrimary?: boolean } = {},
): Promise<UploadResult> {
  const localError = validateImageFile(file);
  if (localError) return { ok: false, error: localError };

  const contentType = file.type as AllowedImageType;

  // 1. Presign.
  let presign: { url: string; key: string; headers?: Record<string, string> };
  try {
    const res = await fetch("/api/uploads/presign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contentType, size: file.size }),
    });
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json?.error?.message ?? "Could not start upload." };
    }
    presign = json.data;
  } catch {
    return { ok: false, error: "Could not start upload." };
  }

  // 2. PUT the bytes directly to storage.
  try {
    const put = await fetch(presign.url, {
      method: "PUT",
      headers: presign.headers ?? { "content-type": contentType },
      body: file,
    });
    if (!put.ok) return { ok: false, error: "Upload to storage failed." };
  } catch {
    return { ok: false, error: "Upload to storage failed." };
  }

  // 3. Attach — the server re-verifies the object and enqueues embedding.
  try {
    const res = await fetch(`/api/items/${itemId}/photos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        storageKey: presign.key,
        contentType,
        ...(opts.isPrimary ? { isPrimary: true } : {}),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json?.error?.message ?? "Could not attach photo." };
    }
    return { ok: true, photoId: json.data?.id };
  } catch {
    return { ok: false, error: "Could not attach photo." };
  }
}
