# BRAND.md — Back2You Design System

This document is the single source of truth for the visual identity of **Back2You**, a white-label
lost-&-found management platform. Every token, component pattern, and rule below is derived from the
provided reference mockups (public search hub, staff inventory dashboard, claim confirmation,
tracker registration).

The product ships as a **white-label** system: the tokens below are the *default (reference) theme*.
Each tenant (school / institution) can override a small, well-defined subset (brand color, logo,
name, accent) without touching the rest of the system. See **§8 White-Labeling**.

---

## 1. Design Language

- **Foundation:** Material Design 3 (MD3) color-role system, expressed as design tokens.
- **Feel:** Clean, trustworthy, "administrative-modern." Bright surfaces, soft depth, generous
  whitespace, rounded geometry.
- **Signature devices:**
  - **Glassmorphism cards** (`glass-card`) — translucent white with backdrop blur, used on the
    public/search surfaces.
  - **Bento grids** — responsive auto-fill card grids for matches, stats, and trackers.
  - **Privacy blur** — found-item photos are rendered blurred until a claim is verified in person.
    This is a *brand-level security promise*, not just a visual effect. Never render a full,
    unblurred found-item image to a default (non-staff) user.
  - **Material Symbols** iconography, outlined style.
- **Tone of imagery:** soft, diffused, corporate-neutral product/photography; high-key lighting.

---

## 2. Color Tokens (Reference Theme — Light)

MD3 roles. These map 1:1 to the Tailwind `@theme` variables in the app (see §8 for how they are
declared). All values are the exact hexes from the reference build.

### Primary / brand
| Token | Hex |
|---|---|
| `primary` | `#003d9b` |
| `on-primary` | `#ffffff` |
| `primary-container` | `#0052cc` |
| `on-primary-container` | `#c4d2ff` |
| `primary-fixed` | `#dae2ff` |
| `primary-fixed-dim` | `#b2c5ff` |
| `on-primary-fixed` | `#001848` |
| `on-primary-fixed-variant` | `#0040a2` |
| `inverse-primary` | `#b2c5ff` |
| `surface-tint` | `#0c56d0` |

### Secondary (success / green)
| Token | Hex |
|---|---|
| `secondary` | `#006c47` |
| `on-secondary` | `#ffffff` |
| `secondary-container` | `#82f9be` |
| `on-secondary-container` | `#00734c` |
| `secondary-fixed` | `#82f9be` |
| `secondary-fixed-dim` | `#65dca4` |
| `on-secondary-fixed` | `#002113` |
| `on-secondary-fixed-variant` | `#005235` |

### Tertiary (warm accent / alerts)
| Token | Hex |
|---|---|
| `tertiary` | `#7b2600` |
| `on-tertiary` | `#ffffff` |
| `tertiary-container` | `#a33500` |
| `on-tertiary-container` | `#ffc6b2` |
| `tertiary-fixed` | `#ffdbcf` |
| `tertiary-fixed-dim` | `#ffb59b` |
| `on-tertiary-fixed` | `#380d00` |
| `on-tertiary-fixed-variant` | `#812800` |

### Error
| Token | Hex |
|---|---|
| `error` | `#ba1a1a` |
| `on-error` | `#ffffff` |
| `error-container` | `#ffdad6` |
| `on-error-container` | `#93000a` |

### Surfaces & neutrals
| Token | Hex |
|---|---|
| `background` | `#f9f9ff` |
| `on-background` | `#091c35` |
| `surface` | `#f9f9ff` |
| `on-surface` | `#091c35` |
| `surface-variant` | `#d6e3ff` |
| `on-surface-variant` | `#434654` |
| `surface-bright` | `#f9f9ff` |
| `surface-dim` | `#cadbfc` |
| `surface-container-lowest` | `#ffffff` |
| `surface-container-low` | `#f0f3ff` |
| `surface-container` | `#e7eeff` |
| `surface-container-high` | `#dfe8ff` |
| `surface-container-highest` | `#d6e3ff` |
| `outline` | `#737685` |
| `outline-variant` | `#c3c6d6` |
| `inverse-surface` | `#20314b` |
| `inverse-on-surface` | `#ecf0ff` |

### Semantic status colors (item / claim lifecycle)
Used by status pills and lifecycle badges. Derived from the mock's `.status-*` classes.
| Status | Background | Text |
|---|---|---|
| Available / Found | `#e7f3ff` (or `#e0f2fe`) | `#0052cc` / `#0369a1` |
| Pending Claim | `#fff4e5` | `#7b2600` |
| Returned / Claimed | `#e6fcf5` (or `#dcfce7`) | `#006c47` / `#166534` |
| Reported Lost | `secondary-container` `#82f9be` | `on-secondary-container` `#00734c` |
| Disposed / Archived | `surface-variant` `#d6e3ff` | `on-surface-variant` `#434654` |

> **Dark mode:** The system is built dark-mode-ready (`class` strategy, `html.dark`). A dark token
> set is not shipped in the reference build; when implementing, generate the MD3 dark tonal palette
> from the same primary/secondary/tertiary source colors. Ship light-first for MVP.

---

## 3. Typography

- **Typeface:** `Inter` (weights 400/500/600/700/800/900), loaded from Google Fonts. Fallback:
  `system-ui, sans-serif`. Prefer self-hosting via `next/font` in production for privacy + perf.
- **Icon font:** `Material Symbols Outlined`, default variation
  `'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24`. Use `FILL 1` for active/selected states.

### Type scale (name → size / line-height / tracking / weight)
| Token | Size | Line | Tracking | Weight | Use |
|---|---|---|---|---|---|
| `display-lg` | 32px | 40px | −0.02em | 700 | Page titles (desktop) |
| `display-lg-mobile` | 24px | 32px | −0.01em | 700 | Page titles (mobile) |
| `headline-md` | 20px | 28px | — | 600 | Section & card headings |
| `body-base` | 16px | 24px | — | 400 | Default body |
| `body-sm` | 14px | 20px | — | 400 | Secondary text, table cells |
| `label-md` | 12px | 16px | 0.05em | 600 | Labels, nav, buttons, pills (often UPPERCASE) |
| `mono-label` | 13px | 18px | 0em | 500 | Tracker IDs / reference codes (use a mono stack) |

> IDs and reference codes (`B2Y-9981-XP`, `#B2Y-9821`) render in a monospace treatment
> (`font-mono`) even though the reference config aliases it to Inter — prefer a real mono
> (`ui-monospace, "JetBrains Mono", monospace`) for legibility of codes.

---

## 4. Spacing, Radius, Elevation

### Spacing tokens
| Token | Value |
|---|---|
| `stack-sm` | 4px |
| `base` | 8px |
| `stack-md` | 12px |
| `gutter` / `stack-lg` | 24px |
| `container-padding-mobile` | 16px |
| `container-padding-desktop` | 32px |

### Radius tokens (note: intentionally *smaller* than typical Tailwind defaults)
| Token | Value |
|---|---|
| `DEFAULT` | 2px (`0.125rem`) |
| `lg` | 4px (`0.25rem`) |
| `xl` | 8px (`0.5rem`) |
| `full` (as used) | 12px (`0.75rem`) — cards & primary containers |
| pills / avatars | `rounded-full` (true 9999px) |

Cards use `rounded-xl` (8px). Hero/feature cards and pills round more. Buttons: `rounded-lg`→`rounded-full`.

### Elevation
- Cards rest flat with a 1px `outline-variant` border; **hover** lifts with `shadow-xl` and, for
  tracker/list cards, a `translateY(-4px)`.
- Primary buttons carry a soft colored shadow: `shadow-lg shadow-primary/20`.
- Glass cards: `background: rgba(255,255,255,0.8); backdrop-filter: blur(8–10px); border: 1px solid rgba(235,236,240,.5)`.

---

## 5. Core Components & Patterns

**Top navigation bar** — sticky, `h-16`, `bg-surface`, bottom `outline-variant` border. Left: wordmark
(`text-primary`, bold) + horizontal nav; active link uses `text-primary` + 2px bottom border. Right:
notification & help icon buttons + circular avatar.

**Side navigation** — 240–280px, sticky, `bg-surface`, right border. Item rows `py-3 px-4/8`; the
active row is `bg-primary-container text-on-primary-container` with a 2px left primary border and
`rounded-r-full`. Bottom-pinned Settings / Support. A prominent **"Add New Item"** primary button
sits above the nav on staff surfaces.

**Buttons**
- Primary: `bg-primary text-on-primary`, `rounded-lg`/`rounded-full`, `active:scale-95`.
- Tonal: `bg-surface-variant text-primary`.
- Outlined: `border border-outline-variant`, hover `bg-surface-container`.
- Icon button: `p-2 rounded-full hover:bg-surface-container`.

**Cards**
- Standard card: `bg-surface-container-lowest`/white, `border border-outline-variant`, `rounded-xl`, `p-5/6/8`.
- Glass card (public/search): translucent + blur (see §4).
- Dashed "CTA" card: `border-2 border-dashed border-outline-variant`, hover `border-primary` — used
  for "Report Lost Item", "Add photo", empty states.

**Status pill** — `rounded` (4px), `px-2 py-1`, `text-[10–11px]`, `font-bold`, `uppercase`, colored
per §2 status table.

**Item / match card** — image header (`h-48`, `object-cover`), **privacy blur** on found-item photos
(`blur-sm opacity-80`, clearing to `blur-0` only on staff hover), a "Found Xh ago" chip top-left, an
`ID: ####` chip, and an action row (`This is mine` primary + info button).

**Table** (staff inventory) — header `bg-surface-container`, `uppercase label-md` columns, rows with
`divide-y divide-outline-variant`, hover `bg-background`, 12px-radius thumbnail, primary "View
Details" link, right-aligned actions, pill status column, footer pagination.

**Modal** — centered, `bg-on-surface/40` scrim, white panel `rounded-xl`, header with title + close,
body form grid, footer with outlined Cancel + primary Save. Close on scrim click / Esc.

**Bento grid** — `grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px` for match
results; fixed 4-col responsive grids for stat tiles and tracker cards.

**Stat tile** — `bg-surface-container-low`, border, `rounded-xl`, circular icon chip (role-colored)
+ label + big `headline-md` number.

**FAB** — fixed bottom-right, 56px, `bg-primary`, `rounded-full`, `shadow-xl shadow-primary/30`,
hover `scale-110`. Used for chat/help (web) and QR-scan (mobile).

**Map surface** — full-bleed map with a floating glass info panel (location preview) bottom-left and
an "Open in Maps" action. Used on claim/collection pages.

**Micro-interactions** — `transition-all`, `active:scale-95/0.98` on press, card hover lift, subtle
`animate-pulse` on "reported lost" location markers, spinner swap on async buttons.

---

## 6. Iconography

Material Symbols Outlined. Canonical usages seen in mocks: `search`, `add_a_photo`, `add_circle`,
`inventory_2`, `image_search`, `qr_code_2`, `qr_code_scanner`, `assignment_turned_in`,
`location_on`, `notifications`, `help_outline`, `settings`, `contact_support`, `check_circle`,
`lock`, `verified_user`, `chat_bubble`, `filter_list`, `download`, `laptop_mac`, `backpack`,
`wallet`, `key`. Keep icon usage semantic and consistent across web + mobile.

---

## 7. Accessibility

- Maintain WCAG AA contrast. `primary #003d9b` on white and white on `primary` both pass; verify any
  tenant override with an automated contrast check before allowing it to be saved (§8).
- All icon-only buttons require `aria-label`. Status is never conveyed by color alone — pills always
  carry text.
- Focus rings: `focus:ring-2 focus:ring-primary`. Never remove focus outlines.
- Respect `prefers-reduced-motion`: disable hover lifts / pulse / scale transitions.
- Privacy blur must not be the only barrier to sensitive content — enforce it server-side, not just
  via CSS (see SPEC §image handling).

---

## 8. White-Labeling (Theming Architecture)

The reference theme is the default. Tenants override a constrained token set so the product re-skins
cleanly without breaking contrast or layout.

**Tokens as CSS variables (Tailwind v4 CSS-first).** Declare the full palette in `app/globals.css`
under `@theme`, e.g.:

```css
@import "tailwindcss";

@theme {
  --color-primary: #003d9b;
  --color-on-primary: #ffffff;
  --color-primary-container: #0052cc;
  --color-secondary: #006c47;
  --color-surface: #f9f9ff;
  --color-on-surface: #091c35;
  --color-outline-variant: #c3c6d6;
  /* …full MD3 set from §2… */
  --radius-xl: 0.5rem;
  --spacing-gutter: 24px;
  --font-sans: "Inter", system-ui, sans-serif;
}
```

**Per-tenant overrides at runtime.** The tenant's brand record stores an override map
(`brandColors`, `logoUrl`, `displayName`, optional `fontFamily`). The root layout injects a scoped
`<style>` that overrides only the whitelisted variables on `:root` (or a `data-tenant` scope):

```html
<style>
  :root {
    --color-primary: /* tenant.brandColors.primary */;
    --color-primary-container: /* derived */;
  }
</style>
```

**Rules for overrides**
1. Only `primary`, `secondary`, `tertiary` source colors + logo + display name are tenant-editable.
   Neutrals/surfaces/outlines stay fixed for consistency.
2. On save, **derive** the container/on-/fixed variants from the source color using an MD3 tonal
   palette generator (do not let tenants set 40+ raw hexes).
3. Reject any override that fails AA contrast against its paired `on-*` role.
4. Logo: SVG or PNG, transparent background, max height 32px in the top bar; provide a monochrome
   fallback for the sidebar mark.
5. Never let a tenant override typography scale, spacing, or radius — only the font *family* (from an
   allowlist) is permitted.

**Assets**
- Wordmark: text-based (`Back2You` → tenant `displayName`), `headline-md`, bold, `text-primary`.
- App name and manifest (PWA / Capacitor) are templated from tenant config at build/deploy time for
  dedicated white-label builds; for shared multi-tenant hosting they resolve at runtime by host.

---

## 9. Do / Don't

**Do**
- Use MD3 role tokens, never raw hexes, in components.
- Keep found-item imagery blurred for non-staff, enforced server-side.
- Keep formatting light: rounded-xl cards, 1px outline borders, soft shadows on hover only.
- Use `label-md` uppercase for nav, buttons, chips.

**Don't**
- Don't introduce new accent colors outside the token set.
- Don't use large radii on tables/inputs (system is deliberately low-radius except cards/pills).
- Don't expose real people's faces or reference imagery from the mocks in production — replace with
  tenant/real content.
- Don't rely on color alone for status.
