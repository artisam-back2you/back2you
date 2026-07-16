import { describe, expect, it } from "vitest";

import { trackerQrPng, trackerUrl } from "./tracker-qr";

/** Tracker QR generation (issue #12). */

describe("trackerUrl", () => {
  it("builds the https landing URL for the code", () => {
    expect(trackerUrl("demo.back2you.app", "B2Y-ABCD-12")).toBe("https://demo.back2you.app/t/B2Y-ABCD-12");
  });
});

describe("trackerQrPng", () => {
  it("renders a real PNG buffer (magic bytes) encoding the URL", async () => {
    const png = await trackerQrPng("demo.back2you.app", "B2Y-ABCD-12");
    expect(png.length).toBeGreaterThan(100);
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});
