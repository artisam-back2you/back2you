import "dotenv/config";

import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { Role } from "../src/generated/prisma/enums";

/**
 * Database seed (SPEC §9). Idempotent: creates a default `demo` Tenant plus a
 * global SuperAdmin AND a tenant Admin, both argon2id-hashed from the
 * environment. Re-running converges (no duplicates); rotating
 * `SEED_ADMIN_PASSWORD` and re-seeding updates the hash.
 *
 * SECURITY (SPEC §9, AGENT.md §5/§15):
 *   - FAILS FAST if `SEED_ADMIN_PASSWORD` is unset — never invents a credential.
 *   - Never hard-codes a real password; the value comes only from the env.
 *   - Passwords are argon2id-hashed with the SAME parameters as the app's
 *     `src/server/auth/password.ts` (kept in sync here because that module is
 *     `server-only` and cannot be imported into this plain `tsx` script).
 */

// argon2id params — mirror src/server/auth/password.ts (mem 19 MiB, t=3, p=1).
// `algorithm` omitted: @node-rs/argon2 defaults to Argon2id.
const ARGON2_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 3,
  parallelism: 1,
} as const;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set — cannot run the seed.");
}

// Fail closed BEFORE any DB work if the admin password is missing.
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
if (!adminPassword || adminPassword.trim().length === 0) {
  throw new Error(
    "SEED_ADMIN_PASSWORD is not set — refusing to seed. Set it in the " +
      "environment (never hard-code a credential). See SPEC §9.",
  );
}

const tenantSlug = process.env.SEED_TENANT_SLUG ?? "demo";
const adminUsername = process.env.SEED_ADMIN_USERNAME ?? "admin";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

/**
 * Idempotent user upsert. The unique key is the compound `[tenantId, username]`,
 * and `tenantId` is nullable (SuperAdmin), which Prisma's `upsert` handles
 * awkwardly for the null case — so we find-then-create/update explicitly.
 */
async function upsertUser(params: {
  tenantId: string | null;
  username: string;
  name: string;
  role: Role;
  passwordHash: string;
}): Promise<{ id: string; created: boolean }> {
  const existing = await prisma.user.findFirst({
    where: { tenantId: params.tenantId, username: params.username },
    select: { id: true },
  });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        name: params.name,
        role: params.role,
        isActive: true,
        passwordHash: params.passwordHash,
      },
    });
    return { id: existing.id, created: false };
  }

  const created = await prisma.user.create({
    data: {
      tenantId: params.tenantId,
      username: params.username,
      name: params.name,
      role: params.role,
      isActive: true,
      passwordHash: params.passwordHash,
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

async function main(): Promise<void> {
  const passwordHash = await hash(adminPassword!, ARGON2_OPTIONS);

  // 1. Default demo tenant (idempotent by unique slug).
  const tenant = await prisma.tenant.upsert({
    where: { slug: tenantSlug },
    update: {},
    create: {
      slug: tenantSlug,
      displayName: "Back2You Demo",
      brandColors: { primary: "#003d9b" },
      settings: {},
    },
    select: { id: true, slug: true },
  });

  // 2. Global SuperAdmin (tenantId = null).
  const superAdmin = await upsertUser({
    tenantId: null,
    username: adminUsername,
    name: "Platform SuperAdmin",
    role: Role.SUPER_ADMIN,
    passwordHash,
  });

  // 3. Tenant Admin scoped to the demo tenant.
  const tenantAdmin = await upsertUser({
    tenantId: tenant.id,
    username: adminUsername,
    name: "Demo Tenant Admin",
    role: Role.ADMIN,
    passwordHash,
  });

  console.info(
    `[seed] tenant '${tenant.slug}' ready; ` +
      `SuperAdmin '${adminUsername}' ${superAdmin.created ? "created" : "updated"}; ` +
      `tenant Admin '${adminUsername}'@'${tenant.slug}' ${
        tenantAdmin.created ? "created" : "updated"
      }. Password sourced from SEED_ADMIN_PASSWORD (never logged).`,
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
