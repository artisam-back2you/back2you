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
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: VIEWPORT,
    bypassCSP: true,
  });
  const page = await ctx.newPage();
  await page.goto(`/login?t=${TENANT}`);
  await page.getByRole("heading", { name: "Welcome back" }).waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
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
    baseURL: BASE,
    viewport: VIEWPORT,
    storageState: storage,
    recordVideo: { dir: OUT },
    bypassCSP: true,
  });
  const page = await ctx.newPage();
  await page.goto(`/inventory`);
  await page.getByRole("heading", { name: "Inventory" }).waitFor({ state: "visible" });
  await page.locator("table tbody tr").first().waitFor({ state: "visible" });
  // Wait for React hydration — keystrokes before onChange handlers attach are lost.
  await page.waitForLoadState("networkidle");

  // Type the filter visibly for the clip; the table re-renders debounced.
  const search = page.getByLabel("Search inventory by name");
  await search.type("north face", { delay: 90 });
  await expect(search, "typed filter registered in the controlled input").toHaveValue(
    "north face",
  );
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
