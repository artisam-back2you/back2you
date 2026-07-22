# Search Demo Video (Remotion + Playwright) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a ~33s, 1920×1080 marketing MP4 showing item search on both the user (public) and admin (staff) sides of Back2You, by driving the real running app with Playwright and compositing the captures in Remotion.

**Architecture:** A new `video/` pnpm workspace package holds a Remotion project plus two Playwright capture scripts. A seed script creates clean demo items via the app's HTTP API (authed as the seeded admin). Capture scripts log in, drive the user and admin search flows, and dump stills (`.png`) + clips (`.webm`) into `video/public/captures/`. A single Remotion `<Composition>` sequences five scenes (intro → user text → user photo → admin → outro) that composite those assets with Ken-Burns zoom, animated captions, browser chrome, and a music-bed slot that ships muted.

**Tech Stack:** Remotion (`remotion`, `@remotion/cli`, `@remotion/media`, `@remotion/google-fonts`), Playwright (`@playwright/test`), TypeScript, pnpm workspaces, FFmpeg (bundled via Remotion). App side: Next.js 16, Prisma, pgvector (already running).

## Global Constraints

- Node `>=22`, pnpm `^10`. The app must already be running on `http://localhost:3000` with the Docker stack (Postgres+pgvector, Redis, MinIO) healthy before capture/render.
- `SEED_ADMIN_USERNAME` (default `admin`) and `SEED_ADMIN_PASSWORD` must be set in the repo-root `.env`. `VOYAGE_API_KEY` is intentionally NOT required: text search falls back to full-text; the photo-search result is mocked (scene 3).
- All capture uses tenant `demo` via `?t=demo` (dev localhost has no host-based tenant mapping).
- Capture viewport is fixed at 1280×800 (`CAPTURE_WIDTH`/`CAPTURE_HEIGHT` in `video/src/theme.ts`); Remotion scales it up inside a browser-chrome frame to 1920×1080.
- Brand palette comes from the demo tenant / `BRAND.md`: primary `#003d9b`.
- Remotion rules (from the remotion-best-practices skill): drive ALL motion with `useCurrentFrame()` + `interpolate`/`Easing.bezier`; CSS transitions/animations and Tailwind animation classes are FORBIDDEN. Use `staticFile()` for every `public/` asset. Use `<Img>` from `remotion` and `<Video>`/`<Audio>` from `@remotion/media`. Always `premountFor` on `<Sequence>`.
- Determinism: typed strings and timings are hardcoded in the capture scripts; waits use stable selectors (`article` for masked `MatchCard`s, `table tbody tr` for inventory rows).
- Frequent commits; each task ends with an independently runnable/verifiable deliverable.

---

## File Structure

- **Modify:** `pnpm-workspace.yaml` — register the `video` package.
- **Create `video/`** (Remotion + scripts; own deps, isolated from `apps/web`):
  - `package.json` — deps + scripts (`seed`, `capture:user`, `capture:admin`, `render`, `still`).
  - `remotion.config.ts` — entry, codec, image format.
  - `tsconfig.json` — strict TS for the package.
  - `.gitignore` — `node_modules`, `public/captures/*`, `output/*` (keep `.gitkeep`).
  - `src/index.ts` — `registerRoot(RemotionRoot)`.
  - `src/Root.tsx` — registers the `SearchDemo` composition.
  - `src/SearchDemo.tsx` — `<Series>` of the five scenes.
  - `src/theme.ts` — palette, fps/dimensions, scene durations, easing (PURE).
  - `src/theme.test.ts` — vitest unit test for theme timing math.
  - `src/components/BrowserChrome.tsx` — browser frame + URL bar wrapper.
  - `src/components/Caption.tsx` — spring-in bottom caption pill.
  - `src/components/KenBurns.tsx` — zoom/pan over an `<Img>` still.
  - `src/components/AnimatedCursor.tsx` — synthetic cursor with click pulse.
  - `src/scenes/Intro.tsx` — branded title card.
  - `src/scenes/UserText.tsx` — typing clip + results still + captions.
  - `src/scenes/UserPhoto.tsx` — drop-zone still + mocked results still + "illustrative" caption.
  - `src/scenes/Admin.tsx` — login still + inventory clip + filtered-table still + captions.
  - `src/scenes/Outro.tsx` — CTA card.
  - `scripts/lib/http.ts` — shared dotenv load + `loginAsAdmin(requestCtx)` + `createItem`.
  - `scripts/seed-demo.ts` — idempotently create 6 demo items.
  - `scripts/capture-user.ts` — user text + photo captures.
  - `scripts/capture-admin.ts` — admin login still + inventory clip + filtered-table still.
  - `public/captures/.gitkeep`, `public/audio/.gitkeep` — keep dirs tracked.
  - `README.md` — how to run.
- **Create:** `docs/superpowers/plans/2026-07-22-search-demo-video.md` (this file).

---

### Task 1: Scaffold the `video/` workspace + Remotion project

**Files:**
- Modify: `pnpm-workspace.yaml`
- Create: `video/package.json`, `video/remotion.config.ts`, `video/tsconfig.json`, `video/.gitignore`, `video/src/index.ts`, `video/src/Root.tsx`, `video/src/SearchDemo.tsx`, `video/public/captures/.gitkeep`, `video/public/audio/.gitkeep`

**Interfaces:**
- Produces: a working Remotion entry (`src/index.ts` → `Root.tsx` → `SearchDemo.tsx`) that renders a single placeholder composition `SearchDemo`, so `npx remotion still SearchDemo` works end-to-end. Later tasks replace the placeholder scene body.

- [ ] **Step 1: Scaffold with create-video into `video/`**

From the repo root:
```bash
npx create-video@latest --yes --blank --no-tailwind video
```
This creates `video/` with a minimal Remotion blank project (`package.json`, `remotion.config.ts`, `src/index.ts`, `src/Root.tsx`, `public/`).

- [ ] **Step 2: Register the workspace package**

Edit `pnpm-workspace.yaml` — add `video` to `packages`:
```yaml
packages:
  - "apps/*"
  - "video"
  # The Capacitor shell (issue #18) has its OWN native toolchain ...
  - "!apps/mobile"
```

- [ ] **Step 3: Normalize `video/package.json`**

Overwrite `video/package.json` with:
```json
{
  "name": "video",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "remotion studio",
    "seed": "tsx scripts/seed-demo.ts",
    "capture:user": "tsx scripts/capture-user.ts",
    "capture:admin": "tsx scripts/capture-admin.ts",
    "capture": "pnpm run capture:user && pnpm run capture:admin",
    "still": "remotion still SearchDemo --scale=0.5",
    "render": "pnpm run seed && pnpm run capture && remotion render SearchDemo output/demo.mp4 --codec=h264"
  },
  "dependencies": {
    "@remotion/cli": "^4.0.0",
    "@remotion/google-fonts": "^4.0.0",
    "@remotion/media": "^4.0.0",
    "playwright": "^1.61.1",
    "remotion": "^4.0.0"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "tsx": "^4.23.1",
    "typescript": "^5.9.0",
    "vitest": "^4.0.0"
  }
}
```
(Use whatever `^4.0.0` minor create-video pinned for `remotion`/`@remotion/*` to keep them in lockstep — open `video/package.json` after scaffold and align the `@remotion/*` and `remotion` versions to the scaffolded values before installing.)

- [ ] **Step 4: Write `video/.gitignore`**

```
node_modules
public/captures/*
!public/captures/.gitkeep
public/audio/*
!public/audio/.gitkeep
output/*
```

- [ ] **Step 5: Add `.gitkeep` files**

```bash
touch video/public/captures/.gitkeep video/public/audio/.gitkeep
```

- [ ] **Step 6: Write `video/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "scripts"]
}
```

- [ ] **Step 7: Write a placeholder `SearchDemo.tsx`**

`video/src/SearchDemo.tsx`:
```tsx
import React from "react";

export const SearchDemo: React.FC = () => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#003d9b",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#fff",
        fontSize: 80,
        fontFamily: "sans-serif",
      }}
    >
      Back2You demo (scaffold)
    </div>
  );
};
```

- [ ] **Step 8: Point `Root.tsx` at it**

Overwrite `video/src/Root.tsx`:
```tsx
import React from "react";
import { Composition } from "remotion";
import { SearchDemo } from "./SearchDemo";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="SearchDemo"
      component={SearchDemo}
      durationInFrames={90}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
```
Ensure `video/src/index.ts` (from scaffold) is:
```ts
import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";
registerRoot(RemotionRoot);
```

- [ ] **Step 9: Install + install Playwright browsers**

```bash
pnpm install
pnpm --filter video exec playwright install chromium
```

- [ ] **Step 10: Verify a still renders**

```bash
cd video && pnpm exec remotion still SearchDemo out-check.png --scale=0.25
```
Expected: a `video/out-check.png` is written with no errors; the composition `SearchDemo` is found. Delete `out-check.png` after.

- [ ] **Step 11: Commit**

```bash
git add pnpm-workspace.yaml video pnpm-lock.yaml
git commit -m "feat(video): scaffold Remotion video workspace package"
```

---

### Task 2: Theme constants + Google font + timing tests

**Files:**
- Create: `video/src/theme.ts`, `video/src/theme.test.ts`
- Modify: `video/src/SearchDemo.tsx` (use theme constants)

**Interfaces:**
- Produces: `theme.ts` exports `FPS`, `WIDTH`, `HEIGHT`, `CAPTURE_WIDTH`, `CAPTURE_HEIGHT`, `COLORS`, `EASE_ENTER`, `EASE_IN_OUT`, `SCENE_DURATIONS` (frames), `TOTAL_DURATION` (frames), and `FONT_FAMILY` (string). Later tasks import these. `Root.tsx` (Task 5) will use `TOTAL_DURATION`/`FPS`/`WIDTH`/`HEIGHT`.

- [ ] **Step 1: Write the failing test**

`video/src/theme.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  FPS,
  SCENE_DURATIONS,
  TOTAL_DURATION,
  WIDTH,
  HEIGHT,
} from "./theme";

describe("theme timing", () => {
  it("fps is 30 and canvas is 1920x1080", () => {
    expect(FPS).toBe(30);
    expect(WIDTH).toBe(1920);
    expect(HEIGHT).toBe(1080);
  });

  it("scene durations match the 3/9/6/12/3 second plan, in frames", () => {
    expect(SCENE_DURATIONS.intro).toBe(3 * FPS);
    expect(SCENE_DURATIONS.userText).toBe(9 * FPS);
    expect(SCENE_DURATIONS.userPhoto).toBe(6 * FPS);
    expect(SCENE_DURATIONS.admin).toBe(12 * FPS);
    expect(SCENE_DURATIONS.outro).toBe(3 * FPS);
  });

  it("total duration is the sum of scenes (33s)", () => {
    const sum =
      SCENE_DURATIONS.intro +
      SCENE_DURATIONS.userText +
      SCENE_DURATIONS.userPhoto +
      SCENE_DURATIONS.admin +
      SCENE_DURATIONS.outro;
    expect(TOTAL_DURATION).toBe(sum);
    expect(TOTAL_DURATION).toBe(33 * FPS);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd video && pnpm exec vitest run src/theme.test.ts
```
Expected: FAIL — `Cannot find module './theme'`.

- [ ] **Step 3: Write `video/src/theme.ts`**

```ts
import { Easing } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

const { fontFamily } = loadFont("normal", {
  weights: ["400", "600", "800"],
  subsets: ["latin"],
});

export const FONT_FAMILY = fontFamily;

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/** Playwright capture viewport; Remotion scales this up inside BrowserChrome. */
export const CAPTURE_WIDTH = 1280;
export const CAPTURE_HEIGHT = 800;

export const SCENE_DURATIONS = {
  intro: 3 * FPS, // 90
  userText: 9 * FPS, // 270
  userPhoto: 6 * FPS, // 180
  admin: 12 * FPS, // 360
  outro: 3 * FPS, // 90
} as const;

export const TOTAL_DURATION =
  SCENE_DURATIONS.intro +
  SCENE_DURATIONS.userText +
  SCENE_DURATIONS.userPhoto +
  SCENE_DURATIONS.admin +
  SCENE_DURATIONS.outro; // 990 frames = 33s

/** Demo tenant / BRAND.md palette. */
export const COLORS = {
  primary: "#003d9b",
  primaryDark: "#002a6e",
  onPrimary: "#ffffff",
  background: "#f7f9fc",
  surface: "#ffffff",
  onSurface: "#1a1c1e",
  onSurfaceVariant: "#44474e",
  outline: "#c4c7cf",
} as const;

export const EASE_ENTER = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IN_OUT = Easing.bezier(0.45, 0, 0.55, 1);
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd video && pnpm exec vitest run src/theme.test.ts
```
Expected: PASS (3 tests).

- [ ] **Step 5: Use theme constants in the placeholder composition**

Replace `video/src/SearchDemo.tsx` body styling to use `COLORS`/`FONT_FAMILY`:
```tsx
import React from "react";
import { COLORS, FONT_FAMILY } from "./theme";

export const SearchDemo: React.FC = () => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: COLORS.primary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: COLORS.onPrimary,
        fontSize: 80,
        fontFamily: FONT_FAMILY,
      }}
    >
      Back2You demo (scaffold)
    </div>
  );
};
```

- [ ] **Step 6: Verify still renders with the font**

```bash
cd video && pnpm exec remotion still SearchDemo out-check.png --scale=0.25
```
Expected: `out-check.png` written, no errors. Delete it after.

- [ ] **Step 7: Commit**

```bash
git add video/src/theme.ts video/src/theme.test.ts video/src/SearchDemo.tsx
git commit -m "feat(video): add theme constants, Inter font, timing tests"
```

---

### Task 3: Shared Remotion components (BrowserChrome, Caption, KenBurns, AnimatedCursor)

**Files:**
- Create: `video/src/components/BrowserChrome.tsx`, `video/src/components/Caption.tsx`, `video/src/components/KenBurns.tsx`, `video/src/components/AnimatedCursor.tsx`

**Interfaces:**
- Consumes: `theme.ts` (`COLORS`, `EASE_ENTER`, `EASE_IN_OUT`, `FONT_FAMILY`).
- Produces:
  - `<BrowserChrome url="/…">{children}</BrowserChrome>` — a 100%×100% browser frame with a URL pill; children render in the remaining height.
  - `<Caption text="…">` — absolute-positioned bottom caption pill that fades+rises in over ~0.4s.
  - `<KenBurns src="captures/foo.png" from={f} durationInFrames={d}>` — zoom/pan an `<Img>`; `from` defaults to 0, `durationInFrames` defaults to the composition duration.
  - `<AnimatedCursor x={n} y={n} clickAt={f}>` — a cursor at `(x,y)` in px (relative to its parent) with a click ring pulse at frame `clickAt`.

- [ ] **Step 1: Write `BrowserChrome.tsx`**

```tsx
import React from "react";
import { FONT_FAMILY } from "../theme";

export const BrowserChrome: React.FC<{
  url: string;
  children: React.ReactNode;
}> = ({ url, children }) => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#ffffff",
        borderRadius: 16,
        overflow: "hidden",
        border: "1px solid #c4c7cf",
        boxShadow: "0 30px 80px rgba(0,0,0,0.25)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          height: 56,
          flexShrink: 0,
          background: "#f0f3f7",
          borderBottom: "1px solid #d8dce3",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 18px",
        }}
      >
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#ff5f57" }} />
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#febc2e" }} />
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#28c840" }} />
        <div
          style={{
            flex: 1,
            background: "#ffffff",
            border: "1px solid #d8dce3",
            borderRadius: 999,
            padding: "6px 16px",
            color: "#44474e",
            fontSize: 18,
            fontFamily: FONT_FAMILY,
          }}
        >
          {url}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, background: "#fff" }}>{children}</div>
    </div>
  );
};
```

- [ ] **Step 2: Write `Caption.tsx`**

```tsx
import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE_ENTER, FONT_FAMILY } from "../theme";

export const Caption: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = interpolate(frame, [0, 0.4 * fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  const y = interpolate(frame, [0, 0.4 * fps], [16, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 64,
        display: "flex",
        justifyContent: "center",
        opacity,
        transform: `translateY(${y}px)`,
      }}
    >
      <div
        style={{
          background: "rgba(26,28,30,0.85)",
          color: "#ffffff",
          padding: "14px 28px",
          borderRadius: 999,
          fontSize: 30,
          fontWeight: 600,
          fontFamily: FONT_FAMILY,
        }}
      >
        {text}
      </div>
    </div>
  );
};
```

- [ ] **Step 3: Write `KenBurns.tsx`**

```tsx
import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE_IN_OUT } from "../theme";

export const KenBurns: React.FC<{
  src: string;
  from?: number;
  durationInFrames?: number;
}> = ({ src, from = 0, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { durationInFrames: total } = useVideoConfig();
  const dur = durationInFrames ?? total;
  const local = frame - from;
  const scale = interpolate(local, [0, dur], [1.0, 1.12], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  const x = interpolate(local, [0, dur], [0, -40], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  const y = interpolate(local, [0, dur], [0, -24], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  return (
    <div style={{ width: "100%", height: "100%", overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${scale}) translate(${x}px, ${y}px)`,
        }}
      />
    </div>
  );
};
```

- [ ] **Step 4: Write `AnimatedCursor.tsx`**

```tsx
import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { EASE_ENTER } from "../theme";

export const AnimatedCursor: React.FC<{
  x: number;
  y: number;
  clickAt?: number;
}> = ({ x, y, clickAt }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  const ring =
    clickAt !== undefined
      ? interpolate(frame, [clickAt, clickAt + 12], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        opacity,
        transform: "translate(-4px, -4px)",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          width: 28,
          height: 28,
          border: "2px solid #003d9b",
          borderRadius: 999,
          position: "absolute",
          left: -14,
          top: -14,
          transform: `scale(${0.6 + ring * 1.2})`,
          opacity: 1 - ring,
        }}
      />
      <div
        style={{
          width: 0,
          height: 0,
          borderTop: "16px solid transparent",
          borderBottom: "16px solid transparent",
          borderLeft: "22px solid #003d9b",
          borderRadius: 3,
        }}
      />
    </div>
  );
};
```

- [ ] **Step 5: Verify all four compile + render in a still**

Temporarily edit `video/src/SearchDemo.tsx` to mount each component inside a padded container:
```tsx
import React from "react";
import { AbsoluteFill } from "remotion";
import { BrowserChrome } from "./components/BrowserChrome";
import { Caption } from "./components/Caption";
import { KenBurns } from "./components/KenBurns";
import { AnimatedCursor } from "./components/AnimatedCursor";
import { COLORS, FONT_FAMILY } from "./theme";

export const SearchDemo: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: COLORS.background, padding: 60, fontFamily: FONT_FAMILY }}>
      <BrowserChrome url="http://localhost:3000/?t=demo">
        <div style={{ position: "relative", width: "100%", height: "100%", background: "#eef2f7" }}>
          <AnimatedCursor x={400} y={300} clickAt={15} />
          <Caption text="Components render check" />
        </div>
      </BrowserChrome>
    </AbsoluteFill>
  );
};
```
Run:
```bash
cd video && pnpm exec remotion still SearchDemo out-check.png --scale=0.25
```
Expected: `out-check.png` written with no errors. (KenBurns needs a real asset — leave it unmounted here; it is exercised once captures exist in Task 9.) Delete `out-check.png` after.

- [ ] **Step 6: Revert `SearchDemo.tsx` to the Task 2 placeholder**

```tsx
import React from "react";
import { COLORS, FONT_FAMILY } from "./theme";

export const SearchDemo: React.FC = () => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: COLORS.primary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: COLORS.onPrimary,
        fontSize: 80,
        fontFamily: FONT_FAMILY,
      }}
    >
      Back2You demo (scaffold)
    </div>
  );
};
```

- [ ] **Step 7: Commit**

```bash
git add video/src/components
git commit -m "feat(video): add BrowserChrome, Caption, KenBurns, AnimatedCursor"
```

---

### Task 4: Intro + Outro scenes

**Files:**
- Create: `video/src/scenes/Intro.tsx`, `video/src/scenes/Outro.tsx`

**Interfaces:**
- Consumes: `theme.ts` (`COLORS`, `EASE_ENTER`, `FONT_FAMILY`, `FPS`).
- Produces: `<Intro />` and `<Outro />` — full-bleed branded cards, 90 frames each.

- [ ] **Step 1: Write `Intro.tsx`**

```tsx
import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, EASE_ENTER, FONT_FAMILY } from "../theme";

export const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = interpolate(
    frame,
    [0, 0.6 * fps, 2.5 * fps, 3 * fps],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const y = interpolate(frame, [0, 0.8 * fps], [40, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: `radial-gradient(circle at 50% 40%, ${COLORS.primary}, ${COLORS.primaryDark})`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 24,
        opacity,
        transform: `translateY(${y}px)`,
        fontFamily: FONT_FAMILY,
      }}
    >
      <div
        style={{
          width: 104,
          height: 104,
          borderRadius: 28,
          background: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 60,
        }}
      >
        📦
      </div>
      <div style={{ color: COLORS.onPrimary, fontSize: 80, fontWeight: 800, letterSpacing: -1 }}>
        Back2You
      </div>
      <div style={{ color: "rgba(255,255,255,0.85)", fontSize: 30 }}>
        Find your lost item — in seconds.
      </div>
    </div>
  );
};
```

- [ ] **Step 2: Write `Outro.tsx`**

```tsx
import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, EASE_ENTER, FONT_FAMILY } from "../theme";

export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = interpolate(frame, [0, 0.6 * fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: `radial-gradient(circle at 50% 40%, ${COLORS.primary}, ${COLORS.primaryDark})`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 30}px)`,
        fontFamily: FONT_FAMILY,
      }}
    >
      <div style={{ color: COLORS.onPrimary, fontSize: 56, fontWeight: 800 }}>
        Lost something?
      </div>
      <div style={{ color: "rgba(255,255,255,0.9)", fontSize: 32 }}>
        Search found items by description or photo.
      </div>
      <div
        style={{
          marginTop: 12,
          background: COLORS.onPrimary,
          color: COLORS.primary,
          padding: "16px 36px",
          borderRadius: 999,
          fontSize: 28,
          fontWeight: 700,
        }}
      >
        your-org.back2you.app
      </div>
    </div>
  );
};
```

- [ ] **Step 3: Verify each renders as a still**

Temporarily mount `<Intro />` in `SearchDemo.tsx`, run:
```bash
cd video && pnpm exec remotion still SearchDemo out-intro.png --scale=0.5 --frame=30
```
Expected: `out-intro.png` written, branded blue card with "Back2You". Repeat swapping in `<Outro />` at `--frame=15`. Delete both after and revert `SearchDemo.tsx` to the placeholder.

- [ ] **Step 4: Commit**

```bash
git add video/src/scenes/Intro.tsx video/src/scenes/Outro.tsx
git commit -m "feat(video): add Intro and Outro scenes"
```

---

### Task 5: Root composition — wire all five scenes with `<Series>`

**Files:**
- Modify: `video/src/Root.tsx`, `video/src/SearchDemo.tsx`
- Create: `video/src/scenes/UserText.tsx`, `video/src/scenes/UserPhoto.tsx`, `video/src/scenes/Admin.tsx` (placeholder bodies for now; real assets wired in Tasks 9–10)

**Interfaces:**
- Consumes: `theme.ts` (`SCENE_DURATIONS`, `TOTAL_DURATION`, `FPS`, `WIDTH`, `HEIGHT`), all five scene components.
- Produces: the final `SearchDemo` composition at 1920×1080, 30fps, 990 frames, sequencing Intro → UserText → UserPhoto → Admin → Outro.

- [ ] **Step 1: Write placeholder scene bodies**

`video/src/scenes/UserText.tsx`:
```tsx
import React from "react";
import { COLORS, FONT_FAMILY } from "../theme";

export const UserText: React.FC = () => (
  <div
    style={{
      width: "100%",
      height: "100%",
      background: COLORS.background,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: COLORS.onSurface,
      fontSize: 48,
      fontFamily: FONT_FAMILY,
    }}
  >
    User text search (placeholder)
  </div>
);
```
`video/src/scenes/UserPhoto.tsx`:
```tsx
import React from "react";
import { COLORS, FONT_FAMILY } from "../theme";

export const UserPhoto: React.FC = () => (
  <div
    style={{
      width: "100%",
      height: "100%",
      background: COLORS.background,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: COLORS.onSurface,
      fontSize: 48,
      fontFamily: FONT_FAMILY,
    }}
  >
    User photo search (placeholder)
  </div>
);
```
`video/src/scenes/Admin.tsx`:
```tsx
import React from "react";
import { COLORS, FONT_FAMILY } from "../theme";

export const Admin: React.FC = () => (
  <div
    style={{
      width: "100%",
      height: "100%",
      background: COLORS.background,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: COLORS.onSurface,
      fontSize: 48,
      fontFamily: FONT_FAMILY,
    }}
  >
    Admin inventory search (placeholder)
  </div>
);
```

- [ ] **Step 2: Wire `SearchDemo.tsx` as a `<Series>`**

```tsx
import React from "react";
import { Series } from "remotion";
import { SCENE_DURATIONS } from "./theme";
import { Intro } from "./scenes/Intro";
import { UserText } from "./scenes/UserText";
import { UserPhoto } from "./scenes/UserPhoto";
import { Admin } from "./scenes/Admin";
import { Outro } from "./scenes/Outro";

export const SearchDemo: React.FC = () => (
  <Series>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.intro}>
      <Intro />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.userText}>
      <UserText />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.userPhoto}>
      <UserPhoto />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.admin}>
      <Admin />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.outro}>
      <Outro />
    </Series.Sequence>
  </Series>
);
```

- [ ] **Step 3: Use theme constants in `Root.tsx`**

```tsx
import React from "react";
import { Composition } from "remotion";
import { SearchDemo } from "./SearchDemo";
import { FPS, HEIGHT, TOTAL_DURATION, WIDTH } from "./theme";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="SearchDemo"
    component={SearchDemo}
    durationInFrames={TOTAL_DURATION}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
  />
);
```

- [ ] **Step 4: Verify stills at intro and outro frames**

```bash
cd video && pnpm exec remotion still SearchDemo out-intro.png --scale=0.5 --frame=30
cd video && pnpm exec remotion still SearchDemo out-outro.png --scale=0.5 --frame=975
```
Expected: `out-intro.png` shows the branded Intro; `out-outro.png` shows the Outro CTA. (Frames 90–900 show placeholders.) Delete both after.

- [ ] **Step 5: Commit**

```bash
git add video/src
git commit -m "feat(video): wire five-scene Series composition"
```

---

### Task 6: Seed demo items script

**Files:**
- Create: `video/scripts/lib/http.ts`, `video/scripts/seed-demo.ts`

**Interfaces:**
- Consumes: repo-root `.env` (`SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`), app at `http://localhost:3000`.
- Produces: `scripts/lib/http.ts` exports `BASE`, `TENANT`, `loadEnv()`, `loginAsAdmin(request): Promise<void>`, and `createItem(request, fields): Promise<{ id: string; name: string }>` where `fields` is `{ name: string; category: string; description?: string; foundAt: string }`. `seed-demo.ts` uses these to idempotently ensure 6 items exist.

- [ ] **Step 1: Write `video/scripts/lib/http.ts`**

```ts
import dotenv from "dotenv";
import path from "node:path";
import { expect, type APIRequestContext } from "@playwright/test";

loadEnv();

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const TENANT = "demo";

const USERNAME = process.env.SEED_ADMIN_USERNAME ?? "admin";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "";

/** Load the repo-root .env (video/ is one level below apps/). */
export function loadEnv(): void {
  dotenv.config({
    path: path.resolve(import.meta.dirname, "..", "..", ".env"),
  });
}

/** Log in as the demo tenant Admin. Cookies persist on `request`. Mirrors tests/e2e/helpers.ts. */
export async function loginAsAdmin(request: APIRequestContext): Promise<void> {
  expect(PASSWORD, "SEED_ADMIN_PASSWORD must be set in repo-root .env").not.toBe("");
  const res = await request.post(`/api/auth/login?t=${TENANT}`, {
    data: { username: USERNAME, password: PASSWORD },
    headers: { Origin: BASE },
  });
  expect(await detail(res), "admin login").toContain("HTTP 200");
}

/** Create an AVAILABLE found item (staff). Mirrors tests/e2e/helpers.ts. */
export async function createItem(
  request: APIRequestContext,
  fields: { name: string; category: string; description?: string; foundAt: string },
): Promise<{ id: string; name: string }> {
  const res = await request.post(`/api/items`, {
    data: { ...fields },
    headers: { Origin: BASE },
  });
  expect(await detail(res), `create item "${fields.name}"`).toContain("HTTP 201");
  const json = await res.json();
  return { id: json.data.id, name: json.data.name };
}

/** List all inventory item names (paginated) for idempotency checks. */
export async function listItemNames(request: APIRequestContext): Promise<Set<string>> {
  const names = new Set<string>();
  let page = 1;
  for (;;) {
    const res = await request.get(`/api/items?page=${page}&pageSize=100`, {
      headers: { Origin: BASE },
    });
    expect(await detail(res), "list items").toContain("HTTP 200");
    const json = await res.json();
    for (const it of json.data ?? []) names.add(it.name as string);
    const meta = json.meta ?? {};
    if (page >= (meta.pageCount ?? 1)) break;
    page += 1;
  }
  return names;
}

async function detail(res: { status(): number; text(): Promise<string> }): Promise<string> {
  return `HTTP ${res.status()} — ${await res.text()}`;
}
```

- [ ] **Step 2: Write `video/scripts/seed-demo.ts`**

```ts
import { request } from "@playwright/test";
import { createItem, listItemNames, loadEnv, loginAsAdmin } from "./lib/http";

loadEnv();

interface SeedItem {
  name: string;
  category: string;
  description: string;
  daysAgo: number;
}

const ITEMS: SeedItem[] = [
  {
    name: "Blue North Face backpack",
    category: "backpack",
    description: "Blue North Face backpack left on the 2nd floor near the elevators.",
    daysAgo: 2,
  },
  {
    name: "Black North Face backpack",
    category: "backpack",
    description: "Black North Face backpack found in the cafeteria.",
    daysAgo: 5,
  },
  {
    name: "Brown leather wallet",
    category: "wallet",
    description: "Brown leather wallet with a few cards inside.",
    daysAgo: 1,
  },
  {
    name: "Apple iPhone 15",
    category: "electronics",
    description: "Apple iPhone 15, black, found in a meeting room.",
    daysAgo: 3,
  },
  {
    name: "Ray-Ban sunglasses",
    category: "clothing",
    description: "Ray-Ban sunglasses found on a park bench.",
    daysAgo: 7,
  },
  {
    name: "House keys on a lanyard",
    category: "keys",
    description: "House keys on a blue lanyard.",
    daysAgo: 4,
  },
];

function isoDaysAgo(days: number): string {
  // Deterministic-ish: use a fixed recent offset from a base date to keep
  // foundAt non-future and stable across runs. Base = 2026-07-22.
  const base = new Date("2026-07-22T12:00:00Z").getTime();
  return new Date(base - days * 86_400_000).toISOString();
}

async function main(): Promise<void> {
  const ctx = await request.newContext({
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    extraHTTPHeaders: { Origin: process.env.E2E_BASE_URL ?? "http://localhost:3000" },
  });
  try {
    await loginAsAdmin(ctx);
    const existing = await listItemNames(ctx);
    let created = 0;
    for (const item of ITEMS) {
      if (existing.has(item.name)) {
        console.info(`[seed] skip existing "${item.name}"`);
        continue;
      }
      await createItem(ctx, {
        name: item.name,
        category: item.category,
        description: item.description,
        foundAt: isoDaysAgo(item.daysAgo),
      });
      created += 1;
      console.info(`[seed] created "${item.name}"`);
    }
    console.info(`[seed] done; created ${created}, total target ${ITEMS.length}.`);
  } finally {
    await ctx.dispose();
  }
}

main().catch((err) => {
  console.error("[seed] failed:", err);
  process.exitCode = 1;
});
```

- [ ] **Step 3: Add `dotenv` dep**

`dotenv` is already a root/web dependency; add it to `video/package.json` `dependencies`:
```json
    "dotenv": "^17.4.2",
```
Then:
```bash
pnpm install
```

- [ ] **Step 4: Run the seed script**

(App must be running on :3000.)
```bash
cd video && pnpm run seed
```
Expected: logs `created "Blue North Face backpack"` … for each of the 6 (or `skip existing` on re-run), ending `done; created 6, total target 6.` Re-running prints 6 `skip existing` and `created 0`.

- [ ] **Step 5: Verify full-text search returns matches via curl**

```bash
curl -s -X POST http://localhost:3000/api/search/text?t=demo \
  -H 'content-type: application/json' \
  -d '{"q":"blue north face backpack"}' | head -c 400
```
Expected: JSON with a non-empty `"data"` array (masked matches). If `data` is empty, the FTS index may need the description terms — confirm the item exists (`docker compose exec -T postgres psql -U postgres -d back2you -c "select name from \"Item\" where name like '%North Face%';"`) and re-seed; do not proceed to capture with zero matches.

- [ ] **Step 6: Commit**

```bash
git add video/scripts video/package.json pnpm-lock.yaml
git commit -m "feat(video): add idempotent demo-item seed script"
```

---

### Task 7: Capture user flows (text search + mocked photo search)

**Files:**
- Create: `video/scripts/capture-user.ts`

**Interfaces:**
- Consumes: `scripts/lib/http.ts` not needed (user search is public). `theme.ts` (`CAPTURE_WIDTH`, `CAPTURE_HEIGHT`). App on :3000, demo items seeded.
- Produces in `video/public/captures/`:
  - `user-text.webm` — clip of typing the query + clicking Search + results appearing.
  - `user-text-results.png` — still of the masked bento results.
  - `user-photo.png` — still of the photo drop-zone card.
  - `user-photo-results.png` — mocked image-search results still (a real text-search bento for "backpack").

- [ ] **Step 1: Write `video/scripts/capture-user.ts`**

```ts
import { chromium, expect } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH } from "../src/theme";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const T = "demo";
const OUT = path.resolve(import.meta.dirname, "..", "public", "captures");
mkdirSync(OUT, { recursive: true });

const VIEWPORT = { width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT } as const;

async function captureText(): Promise<void> {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VIEWPORT, recordVideo: { dir: OUT } });
  const page = await ctx.newPage();
  await page.goto(`/${T ? `?t=${T}` : ""}`);
  const input = page.getByPlaceholder("e.g. blue north face backpack");
  await input.waitFor({ state: "visible" });
  // Type visibly for the clip.
  await input.type("blue north face backpack", { delay: 90 });
  await page.getByRole("button", { name: "Search" }).click();
  await page.locator("article").first().waitFor({ state: "visible" });
  const cards = await page.locator("article").count();
  expect(cards, "text search returned masked matches").toBeGreaterThan(0);
  await page.screenshot({ path: path.join(OUT, "user-text-results.png") });
  const video = page.video();
  await ctx.close();
  if (video) {
    const finalPath = await video.path();
    renameSync(finalPath, path.join(OUT, "user-text.webm"));
  }
  await browser.close();
  console.info("[capture:user] text search OK");
}

async function capturePhoto(): Promise<void> {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  // Drop-zone still (the "Search by photo" card, before any drop).
  await page.goto(`/${T ? `?t=${T}` : ""}`);
  await page.getByText("Search by photo").waitFor({ state: "visible" });
  await page.screenshot({ path: path.join(OUT, "user-photo.png") });

  // Mocked image-search result: a real text search for "backpack" produces the
  // masked bento we present as an illustrative image-match result.
  await page.getByPlaceholder("e.g. blue north face backpack").fill("backpack");
  await page.getByRole("button", { name: "Search" }).click();
  await page.locator("article").first().waitFor({ state: "visible" });
  const cards = await page.locator("article").count();
  expect(cards, "mocked photo-search bento has matches").toBeGreaterThan(0);
  await page.screenshot({ path: path.join(OUT, "user-photo-results.png") });
  await ctx.close();
  await browser.close();
  console.info("[capture:user] photo search (mocked) OK");
}

async function main(): Promise<void> {
  await captureText();
  await capturePhoto();
  console.info(`[capture:user] wrote assets to ${OUT}`);
}

main().catch((err) => {
  console.error("[capture:user] failed:", err);
  process.exitCode = 1;
});
```

- [ ] **Step 2: Run the user capture**

(App running, demo items seeded.)
```bash
cd video && pnpm run capture:user
```
Expected: prints `text search OK` then `photo search (mocked) OK`, and `video/public/captures/` contains `user-text.webm`, `user-text-results.png`, `user-photo.png`, `user-photo-results.png`. If `text search returned masked matches` fails (0 cards), stop and fix search/seed before continuing.

- [ ] **Step 3: Verify the assets are non-empty**

```bash
cd video && ls -lh public/captures/ && file public/captures/user-text-results.png
```
Expected: four files present with sensible sizes (PNG > 50 KB, webm > 20 KB).

- [ ] **Step 4: Commit**

```bash
git add video/scripts/capture-user.ts
git commit -m "feat(video): capture user text + mocked photo search flows"
```

---

### Task 8: Capture admin flow (login still + inventory clip + filtered table)

**Files:**
- Create: `video/scripts/capture-admin.ts`

**Interfaces:**
- Consumes: `scripts/lib/http.ts` (`BASE`, `TENANT`, `loadEnv`, `loginAsAdmin`). `theme.ts` capture viewport. App on :3000, seeded admin + demo items.
- Produces in `video/public/captures/`:
  - `admin-login.png` — branded `/login?t=demo` card (no submit).
  - `admin.webm` — clip: inventory page, type "north face", filtered table.
  - `admin-results.png` — still of the filtered inventory table.

- [ ] **Step 1: Write `video/scripts/capture-admin.ts`**

```ts
import { chromium, expect, request } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH } from "../src/theme";
import { BASE, loadEnv, loginAsAdmin, TENANT } from "./lib/http";

loadEnv();

const OUT = path.resolve(import.meta.dirname, "..", "public", "captures");
mkdirSync(OUT, { recursive: true });
const VIEWPORT = { width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT } as const;

async function captureLoginStill(): Promise<void> {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  await page.goto(`/login?t=${TENANT}`);
  await page.getByRole("heading", { name: "Welcome back" }).waitFor({ state: "visible" });
  await page.screenshot({ path: path.join(OUT, "admin-login.png") });
  await ctx.close();
  await browser.close();
  console.info("[capture:admin] login still OK");
}

async function captureInventory(): Promise<void> {
  // Auth via API (same-origin), then carry the session cookie into the browser.
  const reqCtx = await request.newContext({
    baseURL: BASE,
    extraHTTPHeaders: { Origin: BASE },
  });
  await loginAsAdmin(reqCtx);
  const storage = await reqCtx.storageState();
  await reqCtx.dispose();

  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: VIEWPORT,
    storageState: storage,
    recordVideo: { dir: OUT },
  });
  const page = await ctx.newPage();
  await page.goto(`/inventory`);
  await page.getByRole("heading", { name: "Inventory" }).waitFor({ state: "visible" });
  await page.locator("table tbody tr").first().waitFor({ state: "visible" });

  // Type the filter visibly for the clip; the table re-renders debounced.
  const search = page.getByLabel("Search inventory by name");
  await search.type("north face", { delay: 90 });
  // Wait for the debounced reload + filtered rows.
  await page.waitForTimeout(600);
  await expect(page.locator("table tbody tr").first()).toBeVisible();
  const rows = await page.locator("table tbody tr").count();
  expect(rows, "admin name filter returned rows").toBeGreaterThan(0);

  await page.screenshot({ path: path.join(OUT, "admin-results.png") });
  const video = page.video();
  await ctx.close();
  if (video) {
    const finalPath = await video.path();
    renameSync(finalPath, path.join(OUT, "admin.webm"));
  }
  await browser.close();
  console.info("[capture:admin] inventory clip OK");
}

async function main(): Promise<void> {
  await captureLoginStill();
  await captureInventory();
  console.info(`[capture:admin] wrote assets to ${OUT}`);
}

main().catch((err) => {
  console.error("[capture:admin] failed:", err);
  process.exitCode = 1;
});
```

- [ ] **Step 2: Run the admin capture**

```bash
cd video && pnpm run capture:admin
```
Expected: prints `login still OK` then `inventory clip OK`; `video/public/captures/` now also contains `admin-login.png`, `admin.webm`, `admin-results.png`. If `admin name filter returned rows` fails, confirm the two "North Face" items exist (`docker compose exec -T postgres psql -U postgres -d back2you -c "select name from \"Item\" where name ilike '%north face%';"`) and re-seed.

- [ ] **Step 3: Verify assets**

```bash
cd video && ls -lh public/captures/
```
Expected: `admin-login.png`, `admin.webm`, `admin-results.png` present and non-empty.

- [ ] **Step 4: Commit**

```bash
git add video/scripts/capture-admin.ts
git commit -m "feat(video): capture admin login still + inventory search clip"
```

---

### Task 9: Wire real captures into UserText + UserPhoto scenes

**Files:**
- Modify: `video/src/scenes/UserText.tsx`, `video/src/scenes/UserPhoto.tsx`

**Interfaces:**
- Consumes: captures `user-text.webm`, `user-text-results.png`, `user-photo.png`, `user-photo-results.png` (staticFile). Components: `BrowserChrome`, `Caption`, `KenBurns`, `AnimatedCursor`. `theme.ts` (`SCENE_DURATIONS`, `CAPTURE_WIDTH`, `CAPTURE_HEIGHT`, `WIDTH`, `HEIGHT`).
- Produces: finished `UserText` (typing clip 0–3s, results still with KenBurns + captions 3–9s) and `UserPhoto` (drop-zone still + caption 0–2.5s, mocked results still + "Illustrative" caption 2.5–6s).

- [ ] **Step 1: Write `UserText.tsx`**

```tsx
import React from "react";
import { Sequence, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { staticFile } from "remotion";
import { BrowserChrome } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT, WIDTH } from "../theme";

const PAD = 60; // canvas padding around the browser frame
const FRAME_W = WIDTH - PAD * 2;
const FRAME_H = HEIGHT - PAD * 2;
// Scale the 1280x800 capture up to fill the frame height.
const SCALE = FRAME_H / CAPTURE_HEIGHT;
const SCALED_W = CAPTURE_WIDTH * SCALE;

export const UserText: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#eef2f7",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
      }}
    >
      <div style={{ width: FRAME_W, height: FRAME_H, position: "relative" }}>
        <BrowserChrome url="localhost:3000/?t=demo">
          <div
            style={{
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              transform: `scale(${SCALE})`,
              transformOrigin: "top left",
              position: "absolute",
              left: (FRAME_W - SCALED_W) / 2 / SCALE,
              top: 0,
            }}
          >
            <Sequence from={0} durationInFrames={3 * fps} premountFor={fps}>
              <Video src={staticFile("captures/user-text.webm")} style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }} />
            </Sequence>
            <Sequence from={3 * fps} durationInFrames={6 * fps} premountFor={fps}>
              <KenBurns src="captures/user-text-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={3 * fps} durationInFrames={6 * fps} premountFor={fps}>
        <Caption text="Matches are masked — confirm in person" />
      </Sequence>
    </div>
  );
};
```

> **Note on scaling:** the capture is rendered at 1280×800 inside a div scaled by `SCALE` to fill the frame; `BrowserChrome`'s content area is `FRAME_W × FRAME_H`. If the horizontal centering math looks off in the still check, the fallback is to drop `transform: scale` and instead set the `<Video>`/`<Img>` to `width: "100%"`, `height: "100%"`, `objectFit: "cover"` inside the chrome content area — accept a slight horizontal crop. Pick whichever looks correct in the Step 3 still.

- [ ] **Step 2: Write `UserPhoto.tsx`**

```tsx
import React from "react";
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion";
import { BrowserChrome } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { AnimatedCursor } from "../components/AnimatedCursor";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT, WIDTH } from "../theme";

const PAD = 60;
const FRAME_W = WIDTH - PAD * 2;
const FRAME_H = HEIGHT - PAD * 2;
const SCALE = FRAME_H / CAPTURE_HEIGHT;

export const UserPhoto: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill
      style={{
        background: "#eef2f7",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
      }}
    >
      <div style={{ width: FRAME_W, height: FRAME_H, position: "relative" }}>
        <BrowserChrome url="localhost:3000/?t=demo">
          <div
            style={{
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              transform: `scale(${SCALE})`,
              transformOrigin: "top left",
              position: "relative",
            }}
          >
            <Sequence from={0} durationInFrames={3 * fps} premountFor={fps}>
              <img
                // KenBurns expects a still file; use a plain <img> for the drop zone
                // with a synthetic cursor to suggest the drop.
                src={staticFileUrl("captures/user-photo.png")}
                style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT, objectFit: "cover" }}
              />
              <AnimatedCursor x={CAPTURE_WIDTH * 0.66} y={CAPTURE_HEIGHT * 0.5} clickAt={20} />
            </Sequence>
            <Sequence from={3 * fps} durationInFrames={3 * fps} premountFor={fps}>
              <KenBurns src="captures/user-photo-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={0} durationInFrames={3 * fps} premountFor={fps}>
        <Caption text="Or search by photo" />
      </Sequence>
      <Sequence from={3 * fps} durationInFrames={3 * fps} premountFor={fps}>
        <Caption text="Illustrative — demo data" />
      </Sequence>
    </AbsoluteFill>
  );
};

// Remotion's staticFile, kept out of the JSX import line for clarity.
import { staticFile as staticFileUrl } from "remotion";
```

> If the bottom-of-file `import` triggers a lint warning, move `import { staticFile } from "remotion";` to the top of the file and use `staticFile(...)` directly in the `<img src>`. (Remotion's `<Img>` is preferred for stills, but a plain `<img>` is acceptable for the static drop-zone frame; swap to `<Img>` if the still check shows it not preloaded.)

- [ ] **Step 3: Verify stills at key frames**

```bash
cd video && pnpm exec remotion still SearchDemo out-ut.png --scale=0.5 --frame=120
cd video && pnpm exec remotion still SearchDemo out-up.png --scale=0.5 --frame=320
```
Expected: `out-ut.png` (frame 120, inside UserText results) shows the masked bento inside the browser chrome with a caption; `out-up.png` (frame 320, inside UserPhoto) shows either the drop zone or the mocked bento with the "Illustrative — demo data" caption. Delete both after. Adjust scaling per the Step 1 note if the capture is off-center.

- [ ] **Step 4: Commit**

```bash
git add video/src/scenes/UserText.tsx video/src/scenes/UserPhoto.tsx
git commit -m "feat(video): wire user text + photo search captures into scenes"
```

---

### Task 10: Wire real captures into Admin scene

**Files:**
- Modify: `video/src/scenes/Admin.tsx`

**Interfaces:**
- Consumes: captures `admin-login.png`, `admin.webm`, `admin-results.png`. Components + theme as in Task 9.
- Produces: `Admin` scene — login still 0–2.5s, inventory clip 2.5–8.5s, filtered-table still with KenBurns + captions 8.5–12s.

- [ ] **Step 1: Write `Admin.tsx`**

```tsx
import React from "react";
import { AbsoluteFill, Sequence, staticFile, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { BrowserChrome } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT, WIDTH } from "../theme";

const PAD = 60;
const FRAME_W = WIDTH - PAD * 2;
const FRAME_H = HEIGHT - PAD * 2;
const SCALE = FRAME_H / CAPTURE_HEIGHT;

export const Admin: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill
      style={{
        background: "#eef2f7",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
      }}
    >
      <div style={{ width: FRAME_W, height: FRAME_H, position: "relative" }}>
        <BrowserChrome url="localhost:3000/inventory">
          <div
            style={{
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              transform: `scale(${SCALE})`,
              transformOrigin: "top left",
              position: "relative",
            }}
          >
            <Sequence from={0} durationInFrames={2.5 * fps} premountFor={fps}>
              <KenBurns src="captures/admin-login.png" />
            </Sequence>
            <Sequence from={2.5 * fps} durationInFrames={6 * fps} premountFor={fps}>
              <Video
                src={staticFile("captures/admin.webm")}
                style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }}
              />
            </Sequence>
            <Sequence from={8.5 * fps} durationInFrames={3.5 * fps} premountFor={fps}>
              <KenBurns src="captures/admin-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={0} durationInFrames={2.5 * fps} premountFor={fps}>
        <Caption text="Staff sign in" />
      </Sequence>
      <Sequence from={2.5 * fps} durationInFrames={6 * fps} premountFor={fps}>
        <Caption text="Search the inventory by name" />
      </Sequence>
      <Sequence from={8.5 * fps} durationInFrames={3.5 * fps} premountFor={fps}>
        <Caption text="Filtered, exported, claimed — all in one place" />
      </Sequence>
    </AbsoluteFill>
  );
};
```

- [ ] **Step 2: Verify stills at key frames**

```bash
cd video && pnpm exec remotion still SearchDemo out-adm-login.png --scale=0.5 --frame=405
cd video && pnpm exec remotion still SearchDemo out-adm-table.png --scale=0.5 --frame=1000
```
Expected: frame 405 (login still) shows the branded login card in chrome with "Staff sign in"; frame ~1000... note the Admin scene spans frames 540–900 (intro 0–90 + userText 90–360 + userPhoto 360–540; admin starts at 540). Use `--frame=870` for the filtered-table still: shows the inventory table in chrome with a caption. Delete artifacts after. (Recompute frame offsets from `SCENE_DURATIONS` if you changed any duration.)

- [ ] **Step 3: Commit**

```bash
git add video/src/scenes/Admin.tsx
git commit -m "feat(video): wire admin login + inventory captures into scene"
```

---

### Task 11: Full render pipeline + verify the MP4

**Files:**
- Modify: `video/package.json` (the `render` script already chains seed → capture → render; confirm it).

**Interfaces:**
- Consumes: all scenes wired, captures present, app running.
- Produces: `video/output/demo.mp4` (1920×1080, ~33s, H.264).

- [ ] **Step 1: Confirm the `render` script**

`video/package.json` `scripts.render` should be:
```json
"render": "pnpm run seed && pnpm run capture && remotion render SearchDemo output/demo.mp4 --codec=h264"
```

- [ ] **Step 2: Run the full pipeline**

(App running on :3000.)
```bash
cd video && pnpm run render
```
Expected: seed logs (mostly `skip existing`), capture logs (`OK` ×3), then Remotion renders frames 0–989 and writes `video/output/demo.mp4`.

- [ ] **Step 3: Verify the output with ffprobe**

```bash
cd video && pnpm exec remotion versions >/dev/null 2>&1; ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration,codec_name -of default=noprint_wrappers=1 output/demo.mp4
```
Expected: `width=1920`, `height=1080`, `duration≈33.0`, `codec_name=h264`. If `ffprobe` is unavailable, install via `npx --yes remotion browser ensure` is not needed; instead use `docker compose exec -T postgres` no — use Remotion's bundled ffmpeg: `npx remotion lambda` no. Simplest: open `output/demo.mp4` in a player. The required check is that the file exists and is ~33s/1080p; if `ffprobe` is missing, run:
```bash
cd video && node -e "const {execSync}=require('child_process'); console.log(execSync('npx remotion still SearchDemo /dev/null --frame=0 2>&1').toString())" ; ls -lh output/demo.mp4
```
and confirm `output/demo.mp4` is multiple MB.

- [ ] **Step 4: Commit**

```bash
git add video/package.json
git commit -m "feat(video): full seed→capture→render pipeline; produce demo.mp4"
```
(The MP4 itself is gitignored — it is a build artifact.)

---

### Task 12: `video/README.md` + final wiring check

**Files:**
- Create: `video/README.md`

- [ ] **Step 1: Write `video/README.md`**

````markdown
# Back2You search demo video

A ~33s, 1920×1080 marketing video of item search on both the public (user) and
staff (admin) sides. Drives the **real running app** with Playwright and composites
the captures with Remotion.

## Prerequisites

- The Back2You app running on `http://localhost:3000` (from repo root:
  `docker compose up -d`, then `pnpm dev`).
- Docker stack healthy (Postgres+pgvector, Redis, MinIO).
- `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` set in the repo-root `.env`.
- `VOYAGE_API_KEY` is NOT required: text search uses full-text fallback; the
  photo-search result is mocked (scene 3) and labelled "Illustrative — demo data".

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
| `pnpm run capture:user` | Capture user text search + mocked photo search stills/clip. |
| `pnpm run capture:admin` | Capture admin login still + inventory search clip/still. |
| `pnpm run dev` | Open Remotion Studio to preview/tweak scenes. |
| `pnpm run still` | Render a single still at the default frame for a quick check. |

## Layout

- `src/` — Remotion composition + scenes + shared components + theme.
- `scripts/` — Playwright seed + capture scripts.
- `public/captures/` — generated stills/clips (gitignored).
- `public/audio/` — drop a royalty-free track here and point a `<Audio>` slot at
  it to enable music (ships muted by default).
- `output/` — rendered MP4 (gitignored).
````

- [ ] **Step 2: Final full-run sanity check**

```bash
cd video && pnpm run render && ls -lh output/demo.mp4
```
Expected: `output/demo.mp4` regenerated successfully.

- [ ] **Step 3: Commit**

```bash
git add video/README.md
git commit -m "docs(video): add README with run instructions"
```

---

## Self-Review notes (already applied)

- **Spec coverage:** Output/branding → Task 2 theme + Tasks 4/9/10 scenes; scene list → Tasks 4–5, 9–10; demo data seeding → Task 6; pipeline/file layout → Tasks 1–11; capture approach → Tasks 7–8; Remotion composition → Tasks 3–5, 9–10; testing/verification → Tasks 2 (unit), 7–8 (capture asserts), 11 (ffprobe); out-of-scope respected (no voiceover, no real image search, no Voyage key).
- **Placeholders:** scene bodies are placeholders only in Task 5 and are explicitly replaced in Tasks 9–10 with real code. No "TBD"/"TODO".
- **Type consistency:** `SCENE_DURATIONS` keys (`intro`/`userText`/`userPhoto`/`admin`/`outro`) match across `theme.ts`, `SearchDemo.tsx`, and tests. `createItem`/`loginAsAdmin`/`listItemNames` signatures match between `http.ts` and callers.
- **Known risk:** the capture-scaling math in Tasks 9–10 is the most likely place to need a tweak; each of those tasks includes a fallback (`objectFit: "cover"`) and a still-check step to catch it before the full render.