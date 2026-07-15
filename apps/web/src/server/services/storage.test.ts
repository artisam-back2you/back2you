import { describe, expect, it } from "vitest";

import { buildItemPhotoKey } from "./storage";

/**
 * Storage key generation is a security control: keys must be RANDOM and
 * tenant-partitioned, and MUST NEVER incorporate a user-supplied filename
 * (AGENT.md §4). `buildItemPhotoKey` structurally cannot accept a filename.
 */
describe("buildItemPhotoKey", () => {
  const KEY_RE =
    /^tenants\/([^/]+)\/items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

  it("produces a tenant-partitioned, uuid-based key", () => {
    const key = buildItemPhotoKey("tenant-abc", "image/jpeg");
    const m = key.match(KEY_RE);
    expect(m).not.toBeNull();
    expect(m?.[1]).toBe("tenant-abc");
    expect(m?.[2]).toBe("jpg");
  });

  it("uses the correct extension per content type", () => {
    expect(buildItemPhotoKey("t", "image/jpeg").endsWith(".jpg")).toBe(true);
    expect(buildItemPhotoKey("t", "image/png").endsWith(".png")).toBe(true);
    expect(buildItemPhotoKey("t", "image/webp").endsWith(".webp")).toBe(true);
  });

  it("is random: repeated calls never collide", () => {
    const keys = new Set(
      Array.from({ length: 100 }, () => buildItemPhotoKey("t", "image/png")),
    );
    expect(keys.size).toBe(100);
  });

  it("never embeds caller-controlled text beyond the tenant id", () => {
    // Even if a tenant id contained odd characters, the random middle segment is
    // a uuid — no filename or client string can reach the key.
    const key = buildItemPhotoKey("t1", "image/webp");
    expect(key.split("/").length).toBe(4);
    expect(key).not.toContain("..");
  });
});
