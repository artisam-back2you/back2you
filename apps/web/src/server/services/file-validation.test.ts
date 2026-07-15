import { afterEach, describe, expect, it } from "vitest";

import { __setStorageClient } from "./storage";
import {
  detectImageType,
  isAllowedImageBytes,
  verifyStoredImage,
} from "./file-validation";

/** Real header signatures for the three allowed formats. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
// Disallowed / spoofed payloads.
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const HTML = new TextEncoder().encode("<html><body>hi</body></html>");
const SVG = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>");
// A RIFF container that is NOT WebP (e.g. a WAV) must be rejected.
const RIFF_WAV = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);

describe("detectImageType (magic bytes)", () => {
  it("accepts the three allowed formats", () => {
    expect(detectImageType(JPEG)).toBe("image/jpeg");
    expect(detectImageType(PNG)).toBe("image/png");
    expect(detectImageType(WEBP)).toBe("image/webp");
  });

  it("rejects non-image and spoofed payloads (abuse case)", () => {
    for (const bad of [GIF, HTML, SVG, RIFF_WAV, new Uint8Array(0)]) {
      expect(detectImageType(bad)).toBeNull();
      expect(isAllowedImageBytes(bad)).toBe(false);
    }
  });

  it("rejects a truncated header too short to match", () => {
    expect(detectImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

/** Fake S3 client returning fixed header bytes, so no network is needed. */
function fakeClientReturning(bytes: Uint8Array) {
  return {
    send: async () => ({
      Body: { transformToByteArray: async () => bytes },
    }),
  } as never;
}

describe("verifyStoredImage", () => {
  afterEach(() => __setStorageClient(null));

  it("passes for a real stored image", async () => {
    __setStorageClient(fakeClientReturning(PNG));
    const result = await verifyStoredImage("tenants/t/items/x.png");
    expect(result.ok).toBe(true);
    expect(result.detectedType).toBe("image/png");
  });

  it("rejects a stored object whose real bytes are not an allowed image", async () => {
    __setStorageClient(fakeClientReturning(HTML));
    const result = await verifyStoredImage("tenants/t/items/evil.png");
    expect(result.ok).toBe(false);
    expect(result.detectedType).toBeNull();
  });

  it("rejects a real image whose type mismatches the declared type", async () => {
    // Bytes are really JPEG but the client claimed PNG at presign.
    __setStorageClient(fakeClientReturning(JPEG));
    const result = await verifyStoredImage("tenants/t/items/x.png", "image/png");
    expect(result.ok).toBe(false);
    expect(result.detectedType).toBe("image/jpeg");
  });
});
