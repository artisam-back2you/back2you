# Database & migration conventions

> **Status:** live. Prisma ORM `^7`, PostgreSQL 17, and pgvector landed in the
> database epic (**issue #3**). Read this before making any schema change
> (per `auto-dev.md`). Config lives in `apps/web/prisma.config.ts` (Prisma 7 is
> ESM + Rust-free); the schema is `apps/web/prisma/schema.prisma`.

## Migration ordering (pgvector needs an extension-first migration)

Prisma cannot manage the `vector` extension, the `vector(1024)` column *type*, or
vector indexes (SPEC §5.3, AGENT.md §11). Because the baseline schema creates the
`ItemPhoto.embedding vector(1024)` column, the `vector` type must already exist —
in real databases **and** in the shadow database `prisma migrate dev` uses. That
forces a three-migration order:

1. **`20260715000001_enable_pgvector`** (hand-written) — `CREATE EXTENSION IF NOT
   EXISTS vector;`. Runs first so `vector` exists before any column uses it.
2. **`<timestamp>_init_core_schema`** (Prisma-generated baseline) — all tables,
   relations, indexes, and the `ItemPhoto.embedding vector(1024)` column
   (modelled in Prisma as `Unsupported("vector(1024)")`).
3. **`20260715150000_item_photo_embedding_hnsw`** (hand-written) — defensively
   re-enables the extension / column (`IF NOT EXISTS` guards), then builds the
   **HNSW** index `USING hnsw ("embedding" vector_cosine_ops)`
   (`m = 16, ef_construction = 64`) for cosine KNN (`<=>`), SPEC §5.4.

> **Why extension-first (a refinement of the earlier convention):** an initial
> version of this doc envisaged a single post-baseline `pgvector_hnsw_index`
> migration doing everything. That cannot work — the baseline's `vector(1024)`
> column fails to create if the extension does not yet exist. Enabling the
> extension in its own earlier migration is the correct order.

## Conventions to follow

- **Timestamp naming:** Prisma names migration directories
  `<UTC-timestamp>_<snake_case_description>`, e.g.
  `20260715120000_init_core_schema`. Keep the `YYYYMMDDHHMMSS` UTC prefix so
  migrations sort chronologically; give hand-written migrations the same prefix
  format and a descriptive suffix (e.g. `20260716090000_pgvector_hnsw_index`).
- **One concern per migration**; never edit an already-applied migration —
  add a new one.
- **Required indexes / constraints** (AGENT.md §11): index `tenantId`, `status`,
  `category`, `foundAt`; unique `[tenantId, username]`, tracker `code`, claim
  `referenceCode`.
- **Deploy** with `prisma migrate deploy` (+ the pgvector custom migration) as a
  pre-deploy step on Railway; never run destructive migrations without a backup.
- **Embedding dimension is load-bearing:** index + query must both use 1024 dims
  and the same model. Mismatched dims silently break search — a dimension change
  requires a re-embed/backfill, not an in-place edit.
