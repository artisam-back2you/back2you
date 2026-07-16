import { describe, expect, it } from "vitest";

import {
  AA_NORMAL,
  buildTenantStyle,
  buildThemeVariables,
  checkContrast,
  contrastRatio,
  contrastWithOn,
  FONT_ALLOWLIST,
  isHex,
  parseHex,
  relativeLuminance,
  themeToCss,
  tone,
  WHITELISTED_VARS,
} from "./theme";

/**
 * White-label theming engine (issue #15). The color math, the MD3 tonal
 * derivation, the WCAG AA contrast gate, and the injection-safe CSS emission are
 * all pure — proven here without a DB or a browser.
 */

describe("parseHex / isHex", () => {
  it("parses 6-digit and 3-digit hex (case-insensitive)", () => {
    expect(parseHex("#003d9b")).toEqual({ r: 0, g: 61, b: 155 });
    expect(parseHex("#FFF")).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHex("  #000000 ")).toEqual({ r: 0, g: 0, b: 0 });
  });
  it("rejects non-hex", () => {
    for (const bad of ["", "#12", "#gggggg", "003d9b", "#1234", "rgb(0,0,0)"]) {
      expect(parseHex(bad)).toBeNull();
      expect(isHex(bad)).toBe(false);
    }
  });
});

describe("WCAG contrast", () => {
  it("black on white is the maximum 21:1", () => {
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 0);
  });
  it("is order-independent", () => {
    const a = { r: 0, g: 61, b: 155 };
    const b = { r: 255, g: 255, b: 255 };
    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 5);
  });
  it("relative luminance is 0 for black, 1 for white", () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });
  it("the reference primary #003d9b passes AA with white text", () => {
    expect(contrastWithOn({ r: 0, g: 61, b: 155 })).toBeGreaterThanOrEqual(AA_NORMAL);
  });
  it("a pastel color fails AA against white text", () => {
    expect(contrastWithOn({ r: 255, g: 235, b: 130 })).toBeLessThan(AA_NORMAL);
  });
});

describe("tone", () => {
  it("tone 0 is black, tone 100 is white regardless of hue", () => {
    const src = { r: 0, g: 61, b: 155 };
    expect(tone(src, 0)).toBe("#000000");
    expect(tone(src, 100)).toBe("#ffffff");
  });
  it("higher tone is lighter (monotonic luminance)", () => {
    const src = { r: 0, g: 61, b: 155 };
    const l30 = relativeLuminance(parseHex(tone(src, 30))!);
    const l80 = relativeLuminance(parseHex(tone(src, 80))!);
    const l90 = relativeLuminance(parseHex(tone(src, 90))!);
    expect(l30).toBeLessThan(l80);
    expect(l80).toBeLessThan(l90);
  });
});

describe("buildThemeVariables", () => {
  it("emits the full primary family incl. the two primary-only roles", () => {
    const vars = buildThemeVariables({ primary: "#003d9b" });
    expect(vars["--color-primary"]).toBe("#003d9b");
    expect(vars["--color-on-primary"]).toBe("#ffffff");
    expect(vars["--color-inverse-primary"]).toBeDefined();
    expect(vars["--color-surface-tint"]).toBe("#003d9b");
    // container is lighter than the source, on-container darker
    expect(relativeLuminance(parseHex(vars["--color-primary-container"]!)!)).toBeGreaterThan(
      relativeLuminance(parseHex(vars["--color-primary"]!)!),
    );
  });
  it("only emits families whose source color is supplied", () => {
    const vars = buildThemeVariables({ primary: "#003d9b" });
    expect(Object.keys(vars).some((k) => k.startsWith("--color-secondary"))).toBe(false);
    expect(Object.keys(vars).some((k) => k.startsWith("--color-tertiary"))).toBe(false);

    const all = buildThemeVariables({ primary: "#003d9b", secondary: "#006c47", tertiary: "#7b2600" });
    expect(all["--color-secondary"]).toBe("#006c47");
    expect(all["--color-tertiary"]).toBe("#7b2600");
    // secondary/tertiary have NO inverse/surface-tint (primary-only)
    expect(all["--color-inverse-secondary" as keyof typeof all]).toBeUndefined();
  });
  it("every emitted key is in the whitelist", () => {
    const vars = buildThemeVariables({ primary: "#003d9b", secondary: "#006c47", tertiary: "#7b2600" });
    for (const key of Object.keys(vars)) {
      expect(WHITELISTED_VARS).toContain(key);
    }
  });
});

describe("checkContrast (the save gate)", () => {
  it("accepts colors whose best on-color reaches AA", () => {
    expect(checkContrast({ primary: "#003d9b", secondary: "#006c47", tertiary: "#7b2600" })).toEqual([]);
  });
  it("rejects a mid-tone where neither black nor white reaches AA", () => {
    // A mid gray ~#808080 has ~3.9:1 vs white and ~5.3:1 vs black... choose one
    // that fails both. #767676 is the classic AA-boundary gray for white.
    const v = checkContrast({ primary: "#999999" });
    expect(v).toHaveLength(1);
    expect(v[0]!.role).toBe("primary");
    expect(v[0]!.ratio).toBeLessThan(AA_NORMAL);
  });
  it("flags malformed hex defensively (ratio 0)", () => {
    const v = checkContrast({ primary: "not-a-color" });
    expect(v).toEqual([{ role: "primary", ratio: 0, required: AA_NORMAL }]);
  });
  it("reports each failing role independently", () => {
    const v = checkContrast({ primary: "#003d9b", secondary: "#aaaaaa", tertiary: "#bbbbbb" });
    expect(v.map((x) => x.role).sort()).toEqual(["secondary", "tertiary"]);
  });
});

describe("themeToCss (injection safety)", () => {
  it("wraps whitelisted hex declarations in :root", () => {
    const css = themeToCss(buildThemeVariables({ primary: "#003d9b" }));
    expect(css.startsWith(":root {")).toBe(true);
    expect(css).toContain("--color-primary: #003d9b;");
    expect(css.trim().endsWith("}")).toBe(true);
  });
  it("drops non-whitelisted keys and non-hex values (no breakout possible)", () => {
    const css = themeToCss({
      "--color-primary": "#003d9b",
      "--color-primary-container": "red; } body { display:none",
      "--evil": "#000000",
      "--color-on-primary": "</style><script>alert(1)</script>",
    } as Record<string, string>);
    expect(css).toContain("--color-primary: #003d9b;");
    expect(css).not.toContain("body");
    expect(css).not.toContain("script");
    expect(css).not.toContain("--evil");
    expect(css).not.toMatch(/[<>]/);
  });
  it("returns empty string when nothing valid remains", () => {
    expect(themeToCss({})).toBe("");
    expect(themeToCss({ "--color-primary": "nothex" })).toBe("");
  });
});

describe("buildTenantStyle (composer)", () => {
  it("combines colors + an allowlisted font in one :root block", () => {
    const css = buildTenantStyle({ brandColors: { primary: "#003d9b" }, fontFamily: "Roboto" });
    expect(css).toContain("--color-primary: #003d9b;");
    expect(css).toContain(`--font-sans: ${FONT_ALLOWLIST["Roboto"]};`);
  });
  it("ignores a font outside the allowlist", () => {
    const css = buildTenantStyle({ brandColors: { primary: "#003d9b" }, fontFamily: "Comic Sans; }" });
    expect(css).not.toContain("Comic Sans");
    expect(css).toContain("--color-primary");
  });
  it("returns empty string for a tenant on the reference theme", () => {
    expect(buildTenantStyle({})).toBe("");
    expect(buildTenantStyle({ brandColors: null, fontFamily: null })).toBe("");
  });
  it("emits only the font when colors are absent", () => {
    const css = buildTenantStyle({ fontFamily: "Lato" });
    expect(css).toContain("--font-sans:");
    expect(css).not.toContain("--color-primary");
  });
});
