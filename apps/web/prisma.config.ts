import "dotenv/config";
import { defineConfig, env } from "prisma/config";

/**
 * Prisma 7 CLI configuration (ESM, Rust-free). Replaces the legacy
 * `package.json#prisma` block and moves the datasource URL out of the schema.
 *
 * The `DATABASE_URL` is read from the environment (loaded via `dotenv/config`
 * for CLI invocations); the app-runtime client reads it directly from
 * `process.env`. Never hard-code credentials here.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
