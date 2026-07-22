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
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: VIEWPORT,
    recordVideo: { dir: OUT },
    // The app ships a static script-src 'self' CSP with no nonce, which blocks
    // Next.js inline bootstrap scripts and hydration in a fresh browser. The
    // capture is cosmetic — bypass CSP so the page is interactive.
    bypassCSP: true,
  });
  const page = await ctx.newPage();
  await page.goto(`/?t=${T}`);
  const input = page.getByPlaceholder("e.g. blue north face backpack");
  await input.waitFor({ state: "visible" });
  // Wait for React hydration — keystrokes before onChange handlers attach are lost.
  await page.waitForLoadState("networkidle");
  // Type visibly for the clip.
  await input.type("blue north face backpack", { delay: 90 });
  await expect(input, "typed query registered in the controlled input").toHaveValue(
    "blue north face backpack",
  );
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
  const ctx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT, bypassCSP: true });
  const page = await ctx.newPage();
  // Drop-zone still (the "Search by photo" card, before any drop).
  await page.goto(`/?t=${T}`);
  await page.getByText("Search by photo").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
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
