import { expect, test } from "@playwright/test";

import { seedCreds } from "./helpers";

/**
 * Browser smoke — the app boots, the public surface renders, the dashboard is
 * gated, and a staff login lands in the authenticated shell. Deeper flows are
 * exercised at the HTTP layer in claim-flow / security specs (no browser
 * flakiness) — this proves the rendered app actually serves.
 */

test("the login page renders", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle(/Back2You/);
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
});

test("the dashboard is gated for anonymous visitors", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("a staff user can log in through the UI and reach the dashboard", async ({ page }) => {
  await page.goto("/login?t=demo");
  await page.locator("#username").fill(seedCreds.USERNAME);
  await page.locator("#password").fill(seedCreds.PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
