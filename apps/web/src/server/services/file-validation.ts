import "server-only";

/**
 * Server-side magic-byte file verification (AGENT.md §4, SPEC §10.2).
 *
 * A presigned upload validates the *declared* content type at mint time, but a
 * client can still PUT arbitrary bytes to the URL. Before an uploaded object is
 * ever treated as usable (embedded, served, shown), the pipeline MUST confirm
 * the object's REAL type by inspecting its header bytes. This closes the
 * "claim image/png, upload an HTML/SVG/EXE" attack.
 *
 * These helpers are pure over the byte buffer (`detectImageType`) plus a thin
 * storage-backed wrapper (`verifyStoredImage`) the items/photos epic calls after
 * an upload completes.
 */
import { getObjectHeaderBytes } from "./storage";
import type { AllowedImageType } from "@/lib/uploads";

/**
 * We need at most 12 bytes to discriminate all three allowed formats
 * (WebP requires bytes 0-3 = "RIFF" and 8-11 = "WEBP"). Fetching a small,
 * fixed-size header keeps verification cheap.
 */
export const MAGIC_BYTE_PREFIX_LENGTH = 12;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

/**
 * Identify the real image type from header bytes, or `null` if the buffer is not
 * one of the three allowed formats.
 *
 * - JPEG: `FF D8 FF`
 * - PNG:  `89 50 4E 47 0D 0A 1A 0A`
 * - WebP: `52 49 46 46` ("RIFF") … `57 45 42 50` ("WEBP") at offset 8
 */
export function detectImageType(bytes: Uint8Array): AllowedImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/** True iff `bytes` begin with an allowed image signature. */
export function isAllowedImageBytes(bytes: Uint8Array): boolean {
  return detectImageType(bytes) !== null;
}

export interface VerifiedImage {
  ok: boolean;
  /** The detected real content type, when `ok`. */
  detectedType: AllowedImageType | null;
}

/**
 * Fetch an uploaded object's header bytes and confirm it is really one of the
 * allowed image formats. Optionally require the detected type to match the type
 * the client declared at presign (defends against a claim/reality mismatch).
 *
 * Returns a result object rather than throwing so callers (the photos DAL) can
 * decide how to react (mark the photo rejected, delete the object, etc.).
 */
export async function verifyStoredImage(
  key: string,
  expectedType?: AllowedImageType,
): Promise<VerifiedImage> {
  const header = await getObjectHeaderBytes(key, MAGIC_BYTE_PREFIX_LENGTH);
  const detectedType = detectImageType(header);
  const ok =
    detectedType !== null &&
    (expectedType === undefined || detectedType === expectedType);
  return { ok, detectedType };
}
