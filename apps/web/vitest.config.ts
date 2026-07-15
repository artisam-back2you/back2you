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
    },
  },
});
