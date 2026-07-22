# Search demo video (Remotion + Playwright) — design

**Date:** 2026-07-22
**Status:** Approved (pending user spec review)
**Goal:** A ~35s, 1920×1080 marketing showcase of Back2You's core feature —
searching an item on both the **user** (public) and **admin** (staff) sides —
produced by driving the real running app with Playwright and compositing the
captures in Remotion.

## Context & constraints (verified against the running app)

- App is live at `http://localhost:3000` (health 200); Docker stack
  (Postgres+pgvector, Redis, MinIO, Mailpit) healthy.
- **User search** (`/`, `/search?q=`) — public, no login. Glass-card hero, a
  "Describe what you lost" text input + Search button, a drop/browse photo
  search zone, then a **masked bento** of `MatchCard`s with confidence/category
  filters and a "This is mine" claim button.
- **Admin/staff search** (`/inventory`, login required) — `/login?t=demo`
  (seeded `admin` user; password from `SEED_ADMIN_PASSWORD`), then inventory
  page: "Search by name…" + Category + Status filters (debounced 300ms), a
  results table (Item / Category / Found / Status), pagination, Export CSV.
- **Masked cards render NO photo by design** (`MatchCard.tsx`): a blurred
  category icon header, a confidence chip, the category, area, found-date, a
  masked ref, and "Photo hidden until verified". So the user-search bento looks
  rich without seeding real photos.
- **Voyage API key is not set.** `searchByText` degrades to its full-text
  (lexical) half and still returns matches; `searchByImage` has no lexical
  fallback and returns **zero** matches. Decision: **mock the photo-search
  result** (honest "illustrative" caption) rather than obtain a key.
- Current DB has only 4 junk `zephyrmro…` "leather wallet" rows from old e2e
  runs, no photos, no embeddings. We seed clean demo items and leave the junk
  rows untouched.

## Output & branding

- **Format:** 1920×1080, 30 fps, ~35s, H.264 MP4.
- **Branding:** demo tenant (`Back2You Demo`, primary `#003d9b`) per
  `BRAND.md`; branded intro card + outro CTA. Fonts/icons consistent with the
  app (Material Symbols).
- **Audio:** captions throughout; no AI voiceover in this version. A music-bed
  `<Audio>` slot is wired into the composition but **ships muted/empty** — the
  project does not bundle a licensed track. Drop a royalty-free track into
  `video/public/audio/` and point the slot at it to enable sound.

## Approaches considered

- **A — Hybrid screenshots + screen recordings (chosen).** Playwright captures
  full-page PNGs at key steps **and** short `.webm` clips of live interactions;
  Remotion sequences clips with Ken-Burns zoom/pan on stills, animated
  captions, branded intro/outro, and transitions. Best balance of authenticity
  and marketing polish.
- **B — Pure screen recording** (`page.video()` end-to-end). Most authentic,
  least effort, but a flat screencast — hard to make marketing-grade, fiddly to
  get crisp 1080p. Rejected.
- **C — Pure stills, fully animated in Remotion.** Maximum control, cleanest
  1080p, but loses the "real interaction" feel (no live typing/results). Not
  chosen as the sole approach, but stills are used within A for zoomable
  detail.

## Scene list (~35s)

| # | Scene | Dur | Source |
|---|---|---|---|
| 1 | Intro — logo + "Find your lost item" | 3s | Remotion graphics |
| 2 | User text search — type "blue north face backpack" → masked bento | 9s | Live Playwright clip + still |
| 3 | User photo search — drop image → (mocked) masked bento | 6s | Playwright still + mocked-results still |
| 4 | Admin — login → `/inventory` → search "north face" → filtered table | 12s | Live Playwright clip + stills |
| 5 | Outro — "Lost something? Search at …" CTA | 3s | Remotion graphics |

Scene 3 carries an "illustrative" caption so the mock is explicit. Scenes 2
and 4 are the core feature on both sides.

## Demo data seeding

A standalone script `video/scripts/seed-demo.ts` (separate from the app's
idempotent `prisma/seed.ts`, which it must not modify) creates ~6 clean demo
items in the `demo` tenant by calling `POST /api/items` authenticated as the
seeded admin (reusing the e2e login pattern). Items are chosen so full-text
search returns them and categories map to nice Material icons, e.g.:

- Blue North Face backpack (category `backpack`)
- Black North Face backpack (category `backpack`)
- Leather wallet (category `wallet`)
- Apple iPhone 15 (category `electronics`)
- Ray-Ban sunglasses (category `clothing`)
- House keys (category `keys`)

Each item: `name`, `category`, `description` (FTS-friendly), `foundAt` (recent,
varied dates), `locationId` (optional). No photos required. The script is
idempotent on `name` within the tenant (skip-if-exists) so re-runs converge.
Old `zephyrmro…` rows are left alone.

## Pipeline & file layout

New top-level pnpm workspace package `video/` (keeps Remotion/Playwright deps
out of `apps/web`):

```
video/
  package.json              # remotion, @remotion/cli, playwright
  remotion.config.ts
  src/
    Root.tsx                # composition(s)
    scenes/{Intro,UserText,UserPhoto,Admin,Outro}.tsx
    components/{Caption,DeviceFrame,BrowserChrome,AnimatedCursor}.tsx
    theme.ts                # BRAND palette, fonts, timing, easing
  scripts/
    seed-demo.ts            # create demo items via /api/items (auth as admin)
    capture.ts              # Playwright: login, drive flows, dump PNGs + webm
  public/captures/          # generated stills + clips (gitignored)
  output/demo.mp4           # final render (gitignored)
```

Capture order: `seed-demo` → (app already running on :3000) → `capture` →
`remotion render`. One `pnpm render` script in `video/package.json` ties the
three steps together.

`video/` is registered in `pnpm-workspace.yaml`. `public/captures/` and
`output/` are gitignored.

## Capture approach (Playwright)

- Auth the admin context by reusing the e2e pattern: `POST /api/auth/login?t=demo`
  with `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` (from `tests/e2e/helpers.ts`).
- **Live clips:** `page.video()` on a fresh context while driving the flow.
- **Stills:** `page.screenshot({ fullPage: false })` at decisive moments
  (results rendered, table filtered).
- Fixed 1280×800 viewport for capture; Remotion scales/zooms into a
  browser-chrome frame to fill 1080p.
- Deterministic: typed strings and timings hardcoded; waits on stable
  selectors (the masked `MatchCard` `article`, the inventory `table tbody tr`).
- For the mocked photo-search result (scene 3): capture a real text-search
  bento still and present it as the image-search result, with an
  "Illustrative — demo data" caption overlay so it is not misrepresented as a
  true image match.

## Remotion composition

- `Root.tsx` registers a single `<Composition id="SearchDemo">` at
  1920×1080, 30 fps, durationInFrames = 35 * 30.
- Each scene is a `<Series>` member (or `<Sequence>`) with its own
  `src/scenes/*.tsx`. Stills use `<Img>` + a spring/interpolate Ken-Burns
  transform; clips use `<Video>`. Captions use a shared `<Caption>` with
  spring-in. Browser chrome and an animated cursor are shared components.
- `theme.ts` centralizes brand colors, timing, and easing so scenes stay
  consistent.

## Testing / verification

- `remotion still` spot-checks at key frames (intro, a results frame, outro)
  before the full render.
- The capture script asserts it captured the expected number of stills/clips
  and that result cards / table rows exist — failing loud if the app returned
  no matches, so we never render an empty bento.
- `pnpm render` (in `video/`) runs seed → capture → render and writes
  `video/output/demo.mp4`.

## Out of scope (YAGNI)

- AI voiceover; real photo/image search (would need a Voyage key); a separate
  mobile/vertical cut; multi-tenant white-label variations; background music
  licensing (placeholder track only, swappable).