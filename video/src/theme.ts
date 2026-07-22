import { Easing } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

/**
 * Theme constants for the Back2You search demo. Pure numbers/colors/easing live
 * here; the Inter font is loaded lazily and ONLY in a browser context (Remotion
 * Studio / render). In Node (vitest) `document` is undefined, so we skip the
 * loadFont side-effect — the test imports this module for the numeric timing
 * only, and `FONT_FAMILY` still resolves to a usable family name.
 */
const fontLoad =
  typeof document !== "undefined"
    ? loadFont("normal", { weights: ["400", "600", "800"], subsets: ["latin"] })
    : { fontFamily: "Inter", waitUntilDone: async () => {} };

export const FONT_FAMILY = fontLoad.fontFamily;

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
  outro: 4 * FPS, // 120 — one extra second so the outro voiceover line lands fully
} as const;

export const TOTAL_DURATION =
  SCENE_DURATIONS.intro +
  SCENE_DURATIONS.userText +
  SCENE_DURATIONS.userPhoto +
  SCENE_DURATIONS.admin +
  SCENE_DURATIONS.outro; // 1020 frames = 34s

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