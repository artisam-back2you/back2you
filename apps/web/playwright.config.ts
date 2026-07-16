import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright e2e config (issue #20, SPEC §17.10). The smoke + security suites
 * run against a REAL built app wired to the docker dev stack (Postgres/Redis/
 * MinIO) — see `.github/workflows/ci.yml` and the repo `docker-compose.yml`.
 *
 * Because the suites share one database, they run SERIALLY (`workers: 1`,
 * `fullyParallel: false`) for deterministic state. Port/host are overridable so
 * a developer whose 3000 is occupied can run e.g. `E2E_PORT=3100 pnpm test:e2e`.
 */
const PORT = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 3000;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    // Same-origin by default so API-level requests pass the CSRF guard; the
    // security suite overrides this per-request to prove cross-origin rejection.
    extraHTTPHeaders: { Origin: baseURL },
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Playwright builds the app in CI (separate step) then starts it here. The
  // stack must already be migrated + seeded before this server starts serving.
  webServer: {
    command: "pnpm start",
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      PORT: String(PORT),
      APP_URL: baseURL,
      SESSION_COOKIE_NAME: "b2y_session",
    },
  },
});
