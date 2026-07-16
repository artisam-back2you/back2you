"use client";

import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

import type { TenantBranding } from "@/lib/schemas/tenant";
import {
  AA_NORMAL,
  buildThemeVariables,
  checkContrast,
  contrastWithOn,
  FONT_NAMES,
  isHex,
  parseHex,
  type BrandColors,
} from "@/lib/theme";

/**
 * White-label branding editor (BRAND.md §8, issue #15). Admin-only client form.
 *
 * The tenant edits three SOURCE colors + logo + name + font; the container/on-/
 * fixed variants are DERIVED live via the same pure `@/lib/theme` engine the
 * server uses, so the preview is exactly what will render, and the WCAG-AA
 * `checkContrast` gate is shown BEFORE saving (the server re-checks on PATCH —
 * this is convenience, not the control). Submits to `PATCH /api/tenants/:id`.
 */

const DEFAULTS = { primary: "#003d9b", secondary: "#006c47", tertiary: "#7b2600" };

export default function SettingsBranding({
  tenantId,
  initial,
}: {
  tenantId: string;
  initial: TenantBranding;
}) {
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl ?? "");
  const [fontFamily, setFontFamily] = useState(initial.fontFamily ?? "");

  const [primary, setPrimary] = useState(initial.brandColors?.primary ?? DEFAULTS.primary);
  const [secOn, setSecOn] = useState(Boolean(initial.brandColors?.secondary));
  const [secondary, setSecondary] = useState(initial.brandColors?.secondary ?? DEFAULTS.secondary);
  const [terOn, setTerOn] = useState(Boolean(initial.brandColors?.tertiary));
  const [tertiary, setTertiary] = useState(initial.brandColors?.tertiary ?? DEFAULTS.tertiary);

  const [status, setStatus] = useState<
    { kind: "idle" } | { kind: "saving" } | { kind: "ok" } | { kind: "error"; msg: string }
  >({ kind: "idle" });

  // The exact brand-color payload (source colors) the form would send.
  const brandColors: BrandColors = useMemo(() => {
    const b: BrandColors = { primary };
    if (secOn) b.secondary = secondary;
    if (terOn) b.tertiary = tertiary;
    return b;
  }, [primary, secondary, tertiary, secOn, terOn]);

  const violations = useMemo(() => checkContrast(brandColors), [brandColors]);
  const previewVars = useMemo(
    () => buildThemeVariables(brandColors) as unknown as CSSProperties,
    [brandColors],
  );

  async function onSave() {
    setStatus({ kind: "saving" });
    const body: Record<string, unknown> = { displayName, brandColors };
    body.logoUrl = logoUrl.trim() === "" ? null : logoUrl.trim();
    body.fontFamily = fontFamily === "" ? null : fontFamily;
    try {
      const res = await fetch(`/api/tenants/${tenantId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message?: string } | null };
      if (!res.ok || json.error) {
        setStatus({ kind: "error", msg: json.error?.message ?? "Could not save branding." });
        return;
      }
      setStatus({ kind: "ok" });
    } catch {
      setStatus({ kind: "error", msg: "Network error — please try again." });
    }
  }

  const canSave =
    displayName.trim().length > 0 &&
    isHex(primary) &&
    violations.length === 0 &&
    status.kind !== "saving";

  return (
    <div className="mx-auto max-w-5xl px-container-mobile py-stack-lg md:px-container-desktop">
      <header className="mb-stack-lg">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">Branding</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          White-label your workspace. Only your brand colors, logo, name, and font
          change — spacing, radius, and neutral surfaces stay consistent.
        </p>
      </header>

      <div className="grid gap-gutter lg:grid-cols-[1fr_1fr]">
        {/* ── Editor ─────────────────────────────────────────────── */}
        <section className="flex flex-col gap-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
          <Field label="Display name">
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={80}
              className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            />
          </Field>

          <ColorField label="Primary" value={primary} onChange={setPrimary} ratio={contrastWithOn(parseHex(primary) ?? { r: 0, g: 0, b: 0 })} />

          <ToggleColorField
            label="Secondary accent"
            enabled={secOn}
            onToggle={setSecOn}
            value={secondary}
            onChange={setSecondary}
          />
          <ToggleColorField
            label="Tertiary accent"
            enabled={terOn}
            onToggle={setTerOn}
            value={tertiary}
            onChange={setTertiary}
          />

          <Field label="Logo URL (https or same-origin, ≤32px tall)">
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://…/logo.svg"
              className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            />
          </Field>

          <Field label="Font family">
            <select
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value)}
              className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary"
            >
              <option value="">Default (Inter)</option>
              {FONT_NAMES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </Field>

          {violations.length > 0 ? (
            <p className="rounded-lg bg-error-container px-3 py-2 text-xs font-medium text-on-error-container">
              These colors can’t show white text at WCAG AA and will be rejected:{" "}
              {violations.map((v) => v.role).join(", ")}. Pick a darker shade.
            </p>
          ) : null}

          <div className="flex items-center gap-stack-md">
            <button
              type="button"
              onClick={onSave}
              disabled={!canSave}
              className="inline-flex items-center gap-base rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
            >
              {status.kind === "saving" ? "Saving…" : "Save branding"}
            </button>
            {status.kind === "ok" ? (
              <span className="text-sm font-medium text-secondary">Saved ✓</span>
            ) : null}
            {status.kind === "error" ? (
              <span className="text-sm font-medium text-error">{status.msg}</span>
            ) : null}
          </div>
        </section>

        {/* ── Live preview (scoped to the derived variables) ─────── */}
        <section
          style={previewVars}
          className="flex flex-col gap-stack-lg rounded-2xl border border-outline-variant bg-surface-container-lowest p-6"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
            Live preview
          </span>

          <div className="flex flex-wrap items-center gap-stack-md">
            <button className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary">
              Primary action
            </button>
            <span className="rounded-full bg-primary-container px-3 py-1.5 text-xs font-semibold text-on-primary-container">
              Container
            </span>
            {secOn ? (
              <span className="rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-on-secondary">
                Secondary
              </span>
            ) : null}
            {terOn ? (
              <span className="rounded-full bg-tertiary px-3 py-1.5 text-xs font-semibold text-on-tertiary">
                Tertiary
              </span>
            ) : null}
          </div>

          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <div className="text-sm font-bold text-on-surface">{displayName || "Your workspace"}</div>
            <div className="mt-1 text-xs text-on-surface-variant">
              Surfaces, text, and outlines stay on the reference theme for legibility.
            </div>
            <div className="mt-3 h-1.5 w-full rounded-full bg-surface-tint/30">
              <div className="h-full w-2/3 rounded-full bg-primary" />
            </div>
          </div>

          <ContrastRow
            label="Primary vs. white text"
            ratio={contrastWithOn(parseHex(primary) ?? { r: 0, g: 0, b: 0 })}
          />
        </section>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-stack-sm">
      <span className="text-xs font-semibold text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}

function ColorField({
  label,
  value,
  onChange,
  ratio,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  ratio: number;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-stack-md">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="size-10 shrink-0 cursor-pointer rounded-lg border border-outline-variant bg-surface"
          aria-label={`${label} color`}
        />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-28 rounded-lg border border-outline-variant bg-surface px-2 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
        />
        <AaBadge ratio={ratio} />
      </div>
    </Field>
  );
}

function ToggleColorField({
  label,
  enabled,
  onToggle,
  value,
  onChange,
}: {
  label: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-stack-sm">
      <label className="flex items-center gap-base text-xs font-semibold text-on-surface-variant">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        {label}
      </label>
      {enabled ? (
        <ColorField
          label=""
          value={value}
          onChange={onChange}
          ratio={contrastWithOn(parseHex(value) ?? { r: 0, g: 0, b: 0 })}
        />
      ) : null}
    </div>
  );
}

function AaBadge({ ratio }: { ratio: number }) {
  const pass = ratio >= AA_NORMAL;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        pass ? "bg-secondary-container text-on-secondary-container" : "bg-error-container text-on-error-container"
      }`}
    >
      {pass ? "AA ✓" : "AA ✗"} {ratio.toFixed(1)}:1
    </span>
  );
}

function ContrastRow({ label, ratio }: { label: string; ratio: number }) {
  return (
    <div className="flex items-center justify-between text-xs text-on-surface-variant">
      <span>{label}</span>
      <AaBadge ratio={ratio} />
    </div>
  );
}
