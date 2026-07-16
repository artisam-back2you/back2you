/**
 * White-label theming engine (BRAND.md §8, SPEC §17.7, issue #15). Isomorphic —
 * no server-only imports — so the DAL (contrast gate on save), the API route,
 * the root layout (CSS injection), and the client settings preview all share ONE
 * source of truth for how a tenant's source colors become a full MD3 role set.
 *
 * The contract (BRAND.md §8 rules):
 *   1. A tenant edits ONLY three SOURCE colors — `primary`, `secondary`,
 *      `tertiary` — plus logo + display name + font family. Neutrals, surfaces,
 *      outlines, status colors, radius, spacing and the type scale stay FIXED
 *      (they are never emitted here, so the reference values in globals.css win).
 *   2. The container / on- / fixed variants are DERIVED from each source via an
 *      MD3-style tonal palette (tenants never hand-pick 40+ hexes).
 *   3. Every source color is contrast-validated (WCAG AA) against its paired
 *      `on-` role BEFORE it can be saved — `checkContrast` is the gate.
 *
 * The generated CSS is injection-proof by construction: variable names come from
 * a fixed whitelist and every value is a validated 6-digit hex (`assertHex`), so
 * `themeToCss` can never emit a `<`, `}` or `;` that breaks out of the rule.
 */

// ── color primitives ─────────────────────────────────────────────────────────

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Accepts `#rgb` / `#rrggbb` (case-insensitive). Returns null on any other shape. */
export function parseHex(input: string): Rgb | null {
  const s = input.trim().toLowerCase();
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m3) {
    return {
      r: parseInt(m3[1]! + m3[1]!, 16),
      g: parseInt(m3[2]! + m3[2]!, 16),
      b: parseInt(m3[3]! + m3[3]!, 16),
    };
  }
  const m6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(s);
  if (m6) {
    return {
      r: parseInt(m6[1]!, 16),
      g: parseInt(m6[2]!, 16),
      b: parseInt(m6[3]!, 16),
    };
  }
  return null;
}

/** True iff `input` is a valid `#rgb`/`#rrggbb` hex color. */
export function isHex(input: string): boolean {
  return parseHex(input) !== null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Format an Rgb back to a normalized `#rrggbb` (lowercase, clamped, rounded). */
export function toHex({ r, g, b }: Rgb): string {
  const hx = (n: number) =>
    clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${hx(r)}${hx(g)}${hx(b)}`;
}

// ── HSL (for the tonal ramp) ─────────────────────────────────────────────────

interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

/**
 * Produce the tone at lightness `t` (0..100) on `source`'s tonal palette — its
 * hue and saturation held constant, lightness set to `t%`. An MD3 tonal-palette
 * approximation good enough for a constrained white-label system (a tenant sets
 * a hue; we generate a consistent light/dark ramp from it).
 */
export function tone(source: Rgb, t: number): string {
  const { h, s } = rgbToHsl(source);
  return toHex(hslToRgb({ h, s, l: clamp(t, 0, 100) / 100 }));
}

// ── WCAG contrast ────────────────────────────────────────────────────────────

/** Relative luminance per WCAG 2.1 (sRGB linearization). */
export function relativeLuminance({ r, g, b }: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1..21) between two colors, order-independent. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG AA threshold for normal-size text (BRAND.md §7 requires AA). */
export const AA_NORMAL = 4.5;

const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/**
 * The reference theme fixes every `on-<role>` to WHITE (BRAND.md §2: on-primary,
 * on-secondary, on-tertiary are all `#ffffff`) so brand fills carry white text
 * consistently across the product. A tenant's source color must therefore be
 * dark enough to read white text — which is exactly what the save-time gate
 * (`checkContrast`) enforces. `ON_ROLE_COLOR` is that fixed foreground.
 */
export const ON_ROLE_COLOR = "#ffffff";

/** Contrast of `source` against the fixed white on-color (the gate's metric). */
export function contrastWithOn(source: Rgb): number {
  return contrastRatio(source, WHITE);
}

// ── brand → MD3 role variables ───────────────────────────────────────────────

/** The three tenant-editable SOURCE colors. `secondary`/`tertiary` are optional. */
export interface BrandColors {
  primary: string;
  secondary?: string;
  tertiary?: string;
}

/** The CSS custom properties a tenant may override — nothing outside this set. */
export const WHITELISTED_VARS = [
  // primary family
  "--color-primary",
  "--color-on-primary",
  "--color-primary-container",
  "--color-on-primary-container",
  "--color-primary-fixed",
  "--color-primary-fixed-dim",
  "--color-on-primary-fixed",
  "--color-on-primary-fixed-variant",
  "--color-inverse-primary",
  "--color-surface-tint",
  // secondary family
  "--color-secondary",
  "--color-on-secondary",
  "--color-secondary-container",
  "--color-on-secondary-container",
  "--color-secondary-fixed",
  "--color-secondary-fixed-dim",
  "--color-on-secondary-fixed",
  "--color-on-secondary-fixed-variant",
  // tertiary family
  "--color-tertiary",
  "--color-on-tertiary",
  "--color-tertiary-container",
  "--color-on-tertiary-container",
  "--color-tertiary-fixed",
  "--color-tertiary-fixed-dim",
  "--color-on-tertiary-fixed",
  "--color-on-tertiary-fixed-variant",
] as const;

/**
 * Derive the full tonal role family for one source color. `role` is the CSS
 * prefix (`primary` | `secondary` | `tertiary`). `extra` adds the two
 * primary-only roles (`inverse-primary`, `surface-tint`).
 *
 * Tone map (light scheme, MD3): source is the role itself; container = tone 90;
 * on-container = tone 10; fixed = tone 90; fixed-dim = tone 80; on-fixed = tone
 * 10; on-fixed-variant = tone 30; inverse = tone 80. The `on-<role>` is the fixed
 * white foreground (`ON_ROLE_COLOR`) that the contrast gate guarantees readable.
 */
function deriveRole(
  role: "primary" | "secondary" | "tertiary",
  source: Rgb,
  extra: boolean,
): Record<string, string> {
  const vars: Record<string, string> = {
    [`--color-${role}`]: toHex(source),
    [`--color-on-${role}`]: ON_ROLE_COLOR,
    [`--color-${role}-container`]: tone(source, 90),
    [`--color-on-${role}-container`]: tone(source, 10),
    [`--color-${role}-fixed`]: tone(source, 90),
    [`--color-${role}-fixed-dim`]: tone(source, 80),
    [`--color-on-${role}-fixed`]: tone(source, 10),
    [`--color-on-${role}-fixed-variant`]: tone(source, 30),
  };
  if (extra) {
    vars["--color-inverse-primary"] = tone(source, 80);
    vars["--color-surface-tint"] = toHex(source);
  }
  return vars;
}

/**
 * Build the complete override map from a tenant's source colors. Only families
 * for which a source color is supplied are emitted — an unset `secondary`/
 * `tertiary` leaves the reference theme untouched. Invalid hex is ignored (the
 * schema + `checkContrast` are the enforcing gates; this stays total).
 */
export function buildThemeVariables(brand: BrandColors): Record<string, string> {
  const out: Record<string, string> = {};
  const primary = parseHex(brand.primary);
  if (primary) Object.assign(out, deriveRole("primary", primary, true));
  if (brand.secondary) {
    const s = parseHex(brand.secondary);
    if (s) Object.assign(out, deriveRole("secondary", s, false));
  }
  if (brand.tertiary) {
    const t = parseHex(brand.tertiary);
    if (t) Object.assign(out, deriveRole("tertiary", t, false));
  }
  return out;
}

// ── contrast gate (save-time validation) ─────────────────────────────────────

export interface ContrastViolation {
  role: "primary" | "secondary" | "tertiary";
  ratio: number;
  required: number;
}

/**
 * Validate every supplied source color against its `on-` role (fixed white) at
 * WCAG AA. Returns the list of failing roles (empty = accept). A source too light
 * to carry white text (e.g. a pastel primary) is rejected so a brand button's
 * label never renders below the contrast floor. Malformed hex is reported as a
 * violation with ratio 0 (defense in depth; the schema already rejects it first).
 */
export function checkContrast(brand: BrandColors): ContrastViolation[] {
  const roles: Array<["primary" | "secondary" | "tertiary", string | undefined]> = [
    ["primary", brand.primary],
    ["secondary", brand.secondary],
    ["tertiary", brand.tertiary],
  ];
  const violations: ContrastViolation[] = [];
  for (const [role, hex] of roles) {
    if (!hex) continue;
    const rgb = parseHex(hex);
    if (!rgb) {
      violations.push({ role, ratio: 0, required: AA_NORMAL });
      continue;
    }
    const ratio = contrastWithOn(rgb);
    if (ratio < AA_NORMAL) violations.push({ role, ratio, required: AA_NORMAL });
  }
  return violations;
}

// ── CSS emission ─────────────────────────────────────────────────────────────

const HEX6 = /^#[0-9a-f]{6}$/;

const WHITELIST_SET: ReadonlySet<string> = new Set(WHITELISTED_VARS);

/**
 * Render an override map into a `:root { … }` stylesheet body for injection.
 * Every entry is double-checked here — the property must be whitelisted and the
 * value must be a canonical 6-hex — so a value can never smuggle CSS/HTML out of
 * the declaration. Unknown properties and non-hex values are dropped silently.
 * Returns `""` when nothing valid remains (caller then injects no <style>).
 */
export function themeToCss(vars: Record<string, string>): string {
  const decls: string[] = [];
  for (const key of WHITELISTED_VARS) {
    const value = vars[key];
    if (value === undefined) continue;
    if (!WHITELIST_SET.has(key)) continue; // unreachable, but explicit
    if (!HEX6.test(value)) continue;
    decls.push(`  ${key}: ${value};`);
  }
  if (decls.length === 0) return "";
  return `:root {\n${decls.join("\n")}\n}`;
}

// ── font family allowlist (BRAND.md §8 rule 5) ───────────────────────────────

/**
 * Tenants may override only the font FAMILY, and only from this allowlist (the
 * type scale/spacing/radius stay fixed). Each maps to a full CSS stack; the
 * `--font-sans` variable is what globals.css consumes. `Inter` is the reference
 * default (self-hosted via next/font) and needs no override.
 */
export const FONT_ALLOWLIST: Record<string, string> = {
  Inter: 'var(--font-inter), "Inter", system-ui, sans-serif',
  System: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  Roboto: 'Roboto, system-ui, sans-serif',
  "Open Sans": '"Open Sans", system-ui, sans-serif',
  Lato: 'Lato, system-ui, sans-serif',
  "Source Sans": '"Source Sans 3", "Source Sans Pro", system-ui, sans-serif',
};

/** The valid font-family keys, for the Zod enum + the settings <select>. */
export const FONT_NAMES = Object.keys(FONT_ALLOWLIST);

// ── top-level composer ───────────────────────────────────────────────────────

export interface TenantThemeInput {
  brandColors?: BrandColors | null;
  fontFamily?: string | null;
}

/**
 * The single entry point the root layout uses: turn a tenant's stored branding
 * into the `:root { … }` body to inject (colors derived from the source palette
 * + an optional allowlisted `--font-sans`). Returns `""` when there is nothing
 * to override, so a tenant on the reference theme injects no <style> at all.
 * Safe to render via `dangerouslySetInnerHTML` — see `themeToCss`.
 */
export function buildTenantStyle(input: TenantThemeInput): string {
  const decls: string[] = [];

  if (input.brandColors?.primary) {
    const css = themeToCss(buildThemeVariables(input.brandColors));
    if (css) {
      // splice the inner declarations out of the ":root { … }" wrapper
      decls.push(css.slice(css.indexOf("{") + 1, css.lastIndexOf("}")).trim());
    }
  }

  if (input.fontFamily && input.fontFamily in FONT_ALLOWLIST) {
    decls.push(`  --font-sans: ${FONT_ALLOWLIST[input.fontFamily]};`);
  }

  const body = decls.filter(Boolean).join("\n");
  return body ? `:root {\n${body}\n}` : "";
}
