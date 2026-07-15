import { describe, expect, it } from "vitest";

import {
  ALLOWED_IMAGE_TYPES,
  MAX_UPLOAD_BYTES,
  extensionForType,
  isAllowedImageType,
  presignRequestSchema,
} from "./uploads";

/**
 * Upload policy: only three image types, hard 10 MB cap, unknown fields
 * rejected. This is the first line of defense before a presigned URL is minted.
 */
describe("upload policy constants", () => {
  it("allows exactly jpeg, png, webp", () => {
    expect(Object.keys(ALLOWED_IMAGE_TYPES).sort()).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });

  it("caps uploads at 10 MB", () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
  });

  it("maps content types to canonical extensions", () => {
    expect(extensionForType("image/jpeg")).toBe("jpg");
    expect(extensionForType("image/png")).toBe("png");
    expect(extensionForType("image/webp")).toBe("webp");
  });

  it("isAllowedImageType only accepts the three types", () => {
    expect(isAllowedImageType("image/jpeg")).toBe(true);
    expect(isAllowedImageType("image/gif")).toBe(false);
    expect(isAllowedImageType("application/octet-stream")).toBe(false);
  });
});

describe("presignRequestSchema", () => {
  it("accepts a valid jpeg request under the cap", () => {
    const parsed = presignRequestSchema.safeParse({
      contentType: "image/jpeg",
      size: 1024,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a disallowed content type (abuse case)", () => {
    for (const bad of ["image/gif", "image/svg+xml", "text/html", "application/pdf"]) {
      const parsed = presignRequestSchema.safeParse({ contentType: bad, size: 10 });
      expect(parsed.success).toBe(false);
    }
  });

  it("rejects an oversized declared size (abuse case)", () => {
    const parsed = presignRequestSchema.safeParse({
      contentType: "image/png",
      size: MAX_UPLOAD_BYTES + 1,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects zero / negative / non-integer sizes", () => {
    for (const size of [0, -1, 1.5]) {
      expect(
        presignRequestSchema.safeParse({ contentType: "image/png", size })
          .success,
      ).toBe(false);
    }
  });

  it("rejects unknown fields, incl. an attempt to supply a key/filename", () => {
    const parsed = presignRequestSchema.safeParse({
      contentType: "image/png",
      size: 10,
      filename: "../../etc/passwd",
      key: "attacker-controlled",
    });
    expect(parsed.success).toBe(false);
  });
});
