import { describe, expect, it } from "vitest";

import {
  DEFAULT_MATCH_CONFIG,
  bucketForSimilarity,
  distanceToSimilarity,
  maskReference,
  resolveMatchConfig,
} from "./search";

/**
 * Search masking + thresholds (issue #9). These encode the privacy/correctness
 * contract shared by the search DAL and the #10 UI.
 */

describe("distanceToSimilarity", () => {
  it("maps cosine distance to similarity (1 - d)", () => {
    expect(distanceToSimilarity(0)).toBe(1);
    expect(distanceToSimilarity(0.3)).toBeCloseTo(0.7);
    expect(distanceToSimilarity(1)).toBe(0);
  });
});

describe("bucketForSimilarity — threshold gating", () => {
  const cfg = DEFAULT_MATCH_CONFIG; // min 0.45, likely 0.6

  it("drops matches below the minimum (→ no confident match)", () => {
    expect(bucketForSimilarity(0.44, cfg)).toBeNull();
    expect(bucketForSimilarity(-0.2, cfg)).toBeNull();
  });

  it("buckets possible vs likely at the configured boundary", () => {
    expect(bucketForSimilarity(0.45, cfg)).toBe("possible");
    expect(bucketForSimilarity(0.59, cfg)).toBe("possible");
    expect(bucketForSimilarity(0.6, cfg)).toBe("likely");
    expect(bucketForSimilarity(0.95, cfg)).toBe("likely");
  });
});

describe("resolveMatchConfig — tenant-tunable, clamped", () => {
  it("falls back to defaults for missing/invalid settings", () => {
    expect(resolveMatchConfig(null)).toEqual(DEFAULT_MATCH_CONFIG);
    expect(resolveMatchConfig({ matching: "nope" })).toEqual(DEFAULT_MATCH_CONFIG);
  });

  it("reads and clamps tenant overrides", () => {
    const c = resolveMatchConfig({
      matching: { minSimilarity: 0.5, likelySimilarity: 0.8, maxResults: 5 },
    });
    expect(c).toEqual({ minSimilarity: 0.5, likelySimilarity: 0.8, maxResults: 5 });
  });

  it("keeps likelySimilarity >= minSimilarity and caps maxResults", () => {
    const c = resolveMatchConfig({
      matching: { minSimilarity: 0.7, likelySimilarity: 0.2, maxResults: 999 },
    });
    expect(c.likelySimilarity).toBeGreaterThanOrEqual(c.minSimilarity);
    expect(c.maxResults).toBeLessThanOrEqual(24);
  });
});

describe("maskReference", () => {
  it("is stable and never returns the raw id", () => {
    const id = "cmrmwo8oc0001gqbuzqd5x0mv";
    const ref = maskReference(id);
    expect(ref).toBe(maskReference(id)); // deterministic
    expect(ref).not.toContain(id);
    expect(ref).toMatch(/^M-[0-9A-Z]{7}$/);
  });

  it("differs for different ids", () => {
    expect(maskReference("a")).not.toBe(maskReference("b"));
  });
});
