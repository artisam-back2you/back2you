import "server-only";

/**
 * Prisma client singleton (AGENT.md §2). Placeholder for the scaffold — the
 * real `PrismaClient` instance (with the pgvector-aware schema) is introduced
 * with the database epic (issue #3). Nothing outside `src/server/dal` should
 * ever import the Prisma client directly.
 */
export const DB_PLACEHOLDER = "prisma-client-lands-in-issue-3" as const;
