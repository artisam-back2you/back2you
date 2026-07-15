import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";

/**
 * Prisma client singleton (AGENT.md §2, §3).
 *
 * Prisma 7 is Rust-free: the client talks to Postgres through the `pg` driver
 * adapter (`@prisma/adapter-pg`). A single instance is reused across hot
 * reloads in development to avoid exhausting the connection pool.
 *
 * SECURITY: nothing outside `src/server/dal` should import this client. The DAL
 * is the only layer allowed to touch the database, and it is responsible for
 * session resolution, RBAC, and mandatory `tenantId` scoping on every query.
 * pgvector KNN search runs here via `$queryRaw` (SPEC §5.4).
 */

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set — cannot initialise the database client.",
  );
}

const createPrismaClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createPrismaClient>;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
