# Back2You search demo video

A ~33s, 1920×1080 marketing video of item search on both the public (user) and
staff (admin) sides. Drives the **real running app** with Playwright and composites
the captures with Remotion.

## Prerequisites

- The Back2You app running as a **production build** (`pnpm build && pnpm start`).
  Dev mode (Turbopack) does not hydrate under the app's strict CSP, so captures
  of interactive flows fail there. The capture scripts pass `bypassCSP` to the
  capture browser for the same reason.
- Docker stack healthy (Postgres+pgvector, Redis, MinIO): `docker compose up -d`.
- `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` set in the repo-root `.env`.
- If the app is not on `http://localhost:3000`, set `E2E_BASE_URL` (and start the
  app with a matching `APP_URL`, or its same-origin login check rejects the
  scripts), e.g.:

  ```bash
  # terminal 1 — app on :3001
  cd apps/web && PORT=3001 APP_URL=http://localhost:3001 pnpm start
  # terminal 2 — pipeline
  cd video && E2E_BASE_URL=http://localhost:3001 pnpm run render
  ```
- `VOYAGE_API_KEY` is NOT required: text search uses full-text fallback; the
  photo-search result is mocked (scene 3) and labelled "Illustrative — demo data".
- `ELEVENLABS_API_KEY` in the repo-root `.env` for the voiceover (`pnpm run
  voiceover`). The generated MP3s are gitignored, so run it once before
  rendering on a fresh checkout; without them the render fails on the missing
  `public/audio/vo-*.mp3` files.

## One-command render

```bash
cd video
pnpm install
pnpm exec playwright install chromium
pnpm run render
```

`pnpm run render` runs: `seed` → `capture` (user + admin) → `remotion render`,
writing `video/output/demo.mp4`.

## Individual steps

| Script | What it does |
| --- | --- |
| `pnpm run seed` | Idempotently create 6 demo items in the `demo` tenant via the API. |
| `pnpm run voiceover` | Generate the 5 ElevenLabs TTS voiceover MP3s into `public/audio/`. |
| `pnpm run capture:user` | Capture user text search + mocked photo search stills/clip. |
| `pnpm run capture:admin` | Capture admin login still + inventory search clip/still. |
| `pnpm run dev` | Open Remotion Studio to preview/tweak scenes. |
| `pnpm run still` | Render a single still at the default frame for a quick check. |

## Layout

- `src/` — Remotion composition + scenes + shared components + theme.
- `scripts/` — Playwright seed + capture scripts.
- `public/captures/` — generated stills/clips (gitignored).
- `public/audio/` — drop a royalty-free track here and point an `<Audio>` slot at
  it to enable music (ships muted by default).
- `output/` — rendered MP4 (gitignored).
