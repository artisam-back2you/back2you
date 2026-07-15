import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Vitest config for the web app. Unit tests mock the Prisma layer, so no
 * database is required — the DAL is exercised via injected fake clients and a
 * fake user context. `DATABASE_URL` is set only so the Prisma client singleton
 * (`@/server/db`) can be imported without throwing; it is never connected to.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws when imported outside a React Server Component.
      // In the Node test env there is no client boundary, so stub it out.
      "server-only": fileURLToPath(
        new URL("./src/test-support/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    globals: true,
    include: ["src/**/*.test.ts"],
    env: {
      DATABASE_URL: "postgresql://test:test@localhost:5432/test?schema=public",
      SESSION_COOKIE_NAME: "b2y_session",
      // The storage service imports the validated `env` module, so the S3/Redis
      // required vars must be present. These are dummy values — `getSignedUrl`
      // signs locally (no network), and integration tests point them at a live
      // MinIO explicitly.
      REDIS_URL: "redis://localhost:6379",
      S3_ENDPOINT: "http://localhost:9000",
      S3_REGION: "us-east-1",
      S3_BUCKET: "back2you",
      S3_ACCESS_KEY_ID: "test-access-key",
      S3_SECRET_ACCESS_KEY: "test-secret-key",
      S3_FORCE_PATH_STYLE: "true",
    },
  },
});
