# Back2You

Multi-tenant, **white-label lost-and-found management platform**. Staff log found
items with photos; users find them by text or image (Voyage multimodal
embeddings + pgvector similarity), then claim them in person. Physical QR
"trackers" pre-tag ownership, and a Messenger/WhatsApp bot enables zero-install
search.

> Full product scope lives in [`SPEC.md`](./SPEC.md). Design system:
> [`BRAND.md`](./BRAND.md). Engineering & security playbook:
> [`AGENT.md`](./AGENT.md).

---

## Prerequisites

- **Node.js `>=22`** (22 LTS recommended)
- **pnpm `^10`** (`corepack enable` or install globally)
- **Docker** (with Compose v2) — for the local dev services: Postgres 17 +
  pgvector, Redis, MinIO, and Mailpit

## Local development

The app runs on the **host** (`pnpm dev`, fast HMR); its backing services run in
Docker. Start them, copy the env template, then run the app:

```bash
# from the repo root
docker compose up -d          # Postgres, Redis, MinIO (+ back2you bucket), Mailpit
docker compose ps             # wait until postgres / redis / minio are "healthy"

cp .env.example .env          # then fill in real values (see below)

pnpm install
pnpm dev                      # Next.js app at http://localhost:3000
```

Verify the app is up: `curl http://localhost:3000/api/health`.

To stop the services: `docker compose down` (keeps data) or
`docker compose down -v` (also wipes the data volumes).

### Dev services & ports

| Service | Image | Ports | Notes |
|---|---|---|---|
| Postgres + pgvector | `pgvector/pgvector:pg17` | `5432` | db `back2you`, user/pass `postgres` |
| Redis | `redis:7` | `6379` | append-only persistence |
| MinIO | `minio/minio` | `9000` API, `9001` console | user/pass `minioadmin`; bucket `back2you` auto-created |
| Mailpit | `axllent/mailpit` | `1025` SMTP, `8025` web UI | local email sink (optional) |

The default `.env.example` values already match these containers, so a fresh
checkout works with no edits **except** the secrets marked `__set_me__`
(`VOYAGE_API_KEY`, `MAP_TILE_KEY`, `META_*`, `SEED_ADMIN_PASSWORD`). External
integrations (Voyage, Maps, Meta) are optional and only validated once their
feature is exercised.

### Environment & configuration

Configuration is typed and validated in [`apps/web/src/lib/env.ts`](./apps/web/src/lib/env.ts)
via `@t3-oss/env-nextjs` + Zod. Import `env` from there — never read
`process.env` directly. The server **boots fast-fail**: if a required variable
(e.g. `DATABASE_URL`) is missing or malformed, `pnpm dev` / `pnpm start` exit
immediately with a clear error. All secrets are **server-only** — there are no
`NEXT_PUBLIC_*` variables, so nothing sensitive reaches the client bundle.
Validation is skipped only during `next build` (and when `SKIP_ENV_VALIDATION`
is set), so CI/Docker image builds don't need runtime secrets.

Once the database epic lands, seed the initial admin with `pnpm db:seed` (reads
`SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` from `.env`).

The home page (`/`) is currently a scaffold proof page: it renders with the
self-hosted Inter font, the MD3 `primary`/`on-primary` tokens, and a Material
Symbols glyph — confirming the design-token foundation is wired.

### Common scripts

Run from the repo root (they proxy to `apps/web`) or inside `apps/web`:

| Script | What it does |
|---|---|
| `pnpm dev` | Next.js dev server (Turbopack) |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint (flat config) |
| `pnpm typecheck` | `tsc --noEmit` (strict) |
| `pnpm format` | Prettier write |
| `pnpm test` / `pnpm test:e2e` | Placeholders until Vitest/Playwright land |
| `pnpm db:migrate` / `db:generate` / `db:seed` / `db:studio` | Placeholders until Prisma lands (issue #3) |

## Deployment (Railway)

Deployment is config-as-code in [`railway.json`](./railway.json) (issue #21). It
configures the **`web`** service (built from this repo); the backing services are
Railway plugins/templates.

**Services**
| Service | What | Notes |
|---|---|---|
| `web` | Next.js (Node 22) — this repo | Nixpacks builds it; `engines.node`/`packageManager` pin the toolchain |
| `postgres` | Postgres **with pgvector** | use a pgvector-capable image/template (the `vector` extension + HNSW index come from the migrations) |
| `redis` | Redis | rate limits, caches (fail-open) |
| `storage` | S3-compatible (MinIO template or an external S3) | item photos via presigned URLs |
| `worker` *(optional)* | BullMQ worker | not required for the MVP (embedding is inline) |

**Build & start** (from `railway.json`): build `pnpm build` (Nixpacks runs a
frozen-lockfile install first), start `pnpm start`.

**Release / migrations:** `deploy.preDeployCommand` runs `pnpm db:deploy`
(`prisma migrate deploy`) BEFORE the new release takes traffic — this applies the
core schema, the `enable_pgvector` extension migration, and the HNSW index
migration (all under `apps/web/prisma/migrations`). The **seed is a one-off** (not
per-deploy): run it once after the first deploy — `railway run pnpm db:seed` (it
is idempotent and fails fast if `SEED_ADMIN_PASSWORD` is unset).

**Secrets:** every secret is a **Railway service variable** — never committed.
Required: `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`/`S3_ACCESS_KEY_ID`/
`S3_SECRET_ACCESS_KEY` (+ `S3_BUCKET`/`S3_REGION`/`S3_FORCE_PATH_STYLE`), `APP_URL`.
Feature/integration: `VOYAGE_API_KEY`, `META_APP_SECRET`/`META_VERIFY_TOKEN`/
`TOKEN_ENCRYPTION_KEY` (bot, #14), `SMTP_*`, `NEXT_PUBLIC_MAP_TILE_*`, `SEED_*`.
See [`.env.example`](./.env.example) for the full list.

**Health checks / zero-downtime:** `healthcheckPath` is `/api/health` — a
**readiness** probe that verifies DB + Redis + storage are reachable (200 when
ready, 503 otherwise), so Railway only cuts traffic to a release that can serve.
A separate **liveness** probe at `/api/health/live` is process-up only (a
transient dependency blip won't trigger a restart). Neither probe exposes a secret
— only check names, latency, and a safe error category.

### White-label deployment modes

1. **Single multi-tenant deployment (host-based) — default.** One `web` service
   serves every tenant; the tenant is resolved per request from the `Host` header
   (custom domain / subdomain, see `src/lib/tenant.ts`) and branding is injected
   per request (#15). Add each tenant's custom domain to the one Railway service.
   Cheapest; shared DB with tenant-scoped isolation enforced in the DAL.
2. **Per-tenant dedicated deployment.** A separate Railway service (and DB) per
   tenant for hard isolation / compliance, with the app name + manifest + default
   branding templated from that tenant's config at build/boot via env. Higher
   cost + ops; use only when a tenant requires physical isolation.

> **Not verified in CI:** an actual Railway deploy needs a Railway account, so the
> steps above are validated by the health endpoints + config structure, not a live
> deploy. `railway.json` follows the published schema; `/api/health` is exercised
> by unit + e2e tests against the real docker stack.

## Monorepo layout

```
apps/
  web/                      # the single Next.js 16 app (frontend + backend)
    app/
      (public)/             # public / default-user surfaces (search, claim, tracker)
      (app)/                # staff + admin dashboard
      (admin)/              # superadmin
      (auth)/               # login / logout
      api/                  # route handlers (health, auth, items, webhooks, …)
      globals.css           # Tailwind v4 @theme design tokens (BRAND.md)
      layout.tsx            # root layout: self-hosted Inter + Material Symbols
    src/
      server/{dal,auth,services,db,rate-limit}/   # server-only: security spine
      lib/                  # shared isomorphic utils, zod schemas, types
      components/           # UI components (BRAND.md)
    next.config.ts          # security headers, tight images.remotePatterns
    proxy.ts                # coarse UX redirect ONLY — not the authz boundary
docs/
  features.md               # running changelog of shipped work
  migrations.md             # DB / migration conventions
.env.example                # copy to .env (never commit secrets)
```

## Architecture notes (read before contributing)

- **Authorization lives in the Data Access Layer**, never only in `proxy.ts`.
  App Router middleware has had repeated auth-bypass CVEs (AGENT.md §0, §3).
- **Tenant isolation is mandatory** on every read/write.
- **Tailwind v4 is CSS-first** — there is **no `tailwind.config.js`**; tokens are
  declared in `apps/web/app/globals.css` under `@theme`.
- **Secrets are server-only** — never `NEXT_PUBLIC_*`.

## Tech stack (pinned majors)

Next.js `^16.2` · React `^19.2` · TypeScript `^5.9` (strict) · Tailwind CSS
`^4.3` (CSS-first) · pnpm `^10` · Node `>=22`. Full matrix in AGENT.md §1;
data/ORM (Prisma 7 + Postgres 17 + pgvector), auth, storage, and embeddings are
introduced in subsequent epics.
