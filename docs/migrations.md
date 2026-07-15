# Database & migration conventions

> **Status:** placeholder. No schema exists yet. Prisma ORM `^7`, PostgreSQL 17,
> and pgvector are introduced in the database epic (**issue #3**). Read this
> before making any schema change (per `auto-dev.md`).

## What's coming (issue #3)

- **Prisma migrations** for the relational schema (models in SPEC §5.2), managed
  via `prisma migrate`. Config lives in `prisma.config.ts` (Prisma 7 is ESM +
  Rust-free).
- **A hand-written SQL migration** for the bits Prisma cannot manage
  (SPEC §5.3, AGENT.md §11):
  - `CREATE EXTENSION IF NOT EXISTS vector;`
  - the `ItemPhoto.embedding vector(1024)` column
    (modeled in Prisma as `Unsupported("vector(1024)")`), and
  - the **HNSW** index `USING hnsw (embedding vector_cosine_ops)`
    (`m = 16, ef_construction = 64`).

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
