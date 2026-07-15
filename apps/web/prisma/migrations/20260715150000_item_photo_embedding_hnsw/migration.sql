-- Hand-written pgvector migration (SPEC §5.3, AGENT.md §11). Prisma does not
-- manage the `vector` extension, `vector(1024)` column, or vector indexes, so
-- these are authored by hand and kept as their own migration (one concern).
--
-- The extension is enabled by 20260715000001_enable_pgvector; the
-- `ItemPhoto.embedding vector(1024)` column is created by the init baseline.
-- The guards below make this migration self-sufficient/idempotent even if it is
-- ever replayed against a database that predates those steps.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "ItemPhoto" ADD COLUMN IF NOT EXISTS "embedding" vector(1024);

-- HNSW index for cosine KNN search (SPEC §5.4). `vector_cosine_ops` pairs with
-- the `<=>` cosine-distance operator used by the match query.
CREATE INDEX IF NOT EXISTS "ItemPhoto_embedding_hnsw_idx"
  ON "ItemPhoto"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
