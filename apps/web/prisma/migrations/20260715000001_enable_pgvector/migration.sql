-- Enable pgvector. This runs BEFORE the baseline schema migration so the
-- `vector` type exists when `ItemPhoto.embedding vector(1024)` is created
-- (in both the shadow database used by `prisma migrate dev` and real DBs).
-- Prisma cannot manage extensions, so this is hand-written (AGENT.md §11).
CREATE EXTENSION IF NOT EXISTS vector;
