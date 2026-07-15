import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";

/**
 * Database seed — STUB (issue #3).
 *
 * Issue #5 fleshes this out: it will create the demo `Tenant` and an
 * argon2id-hashed SuperAdmin/Admin from env (`SEED_TENANT_SLUG`,
 * `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`) via idempotent upserts (SPEC §9).
 *
 * SECURITY (enforced when this is implemented): the seed must read the admin
 * password from the environment and FAIL if it is unset — it must never
 * hard-code a real credential. This stub deliberately writes nothing.
 */

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set — cannot run the seed.");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  // Intentionally a no-op for now. Verifies the client + DATABASE_URL wiring
  // without mutating data. Real seeding lands in issue #5.
  console.info(
    "[seed] stub — no data written. Real seeding arrives with issue #5.",
  );
}

main()
  .catch((error) => {
    console.error("[seed] failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
