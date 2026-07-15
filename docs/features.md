# Features changelog

A running log of shipped work. Append a new entry (newest first) with each PR.

---

## 2026-07-15 — Local dev infrastructure & typed env (issue #2)

One-command local stack + fail-fast typed configuration (SPEC §15). Stacked on
issue #1.

- **`docker-compose.yml` (dev services only; app stays on the host):**
  `postgres` (`pgvector/pgvector:pg17`, db `back2you`), `redis` (`redis:7`,
  append-only), `minio` (`minio/minio`, API `9000` / console `9001`) with a
  `createbuckets` init container (`minio/mc`) that creates the `back2you`
  bucket, and optional `mailpit` (`axllent/mailpit`, SMTP `1025` / UI `8025`).
  Named volumes for persistence; healthchecks on every long-running service
  (`pg_isready`, `redis-cli ping`, `mc ready local`, `mailpit readyz`). Ports
  5432/6379/9000/9001 per spec. Verified all four report **healthy** and the
  bucket is created (`docker compose up -d` on this box, port-remapped only to
  dodge pre-occupied host ports).
- **Typed env (`apps/web/src/lib/env.ts`):** `@t3-oss/env-nextjs` `0.13.11` +
  `zod` `4.4.3`. Server-only schema for every SPEC §15.1 var (App, DB, Redis,
  S3/MinIO, Voyage, Maps, Meta, Seed) plus optional SMTP. Required-with-no-
  default: `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`; truly-optional integrations (`VOYAGE_API_KEY`,
  `MAP_TILE_KEY`, `META_*`, `SEED_ADMIN_PASSWORD`, SMTP) are `.optional()`.
  Empty `client: {}` and zero `NEXT_PUBLIC_*` — secrets can never reach the
  client bundle.
- **Boot-time validation:** `apps/web/instrumentation.ts` imports `env` in the
  Node.js runtime at server startup, so `pnpm dev` / `pnpm start` exit
  immediately with a clear Zod error on a missing/invalid required var
  (verified: unsetting `DATABASE_URL` fails boot with
  `❌ Invalid environment variables: path DATABASE_URL`). Validation is skipped
  during `next build` (`NEXT_PHASE === "phase-production-build"`) and when
  `SKIP_ENV_VALIDATION` is set, so builds don't need runtime secrets.
- **Wiring:** `/api/health` now reads `env.NODE_ENV` from the validated module
  (never `process.env`), surfacing only the non-sensitive environment name.
- **`.env.example`:** full SPEC §15.1 coverage retained (from #1) + optional
  Mailpit SMTP block; secrets stay `__set_me__` placeholders.
- **README:** new "Local development" section — `docker compose up -d`, env
  copy, `pnpm dev`, service/port table, and the fail-fast env contract.
- **Verified:** `docker compose config`, `pnpm build`, `pnpm typecheck`,
  `pnpm lint` all pass; no server secret found in `.next/static`.

## 2026-07-15 — Project scaffold, tooling & design tokens (issue #1)

Stood up the foundation every later epic builds on.

- **Monorepo:** pnpm `^10` workspace (`pnpm-workspace.yaml`, `packages: apps/*`),
  Node engine `>=22`. Root scripts proxy to `apps/web`.
- **Next.js app (`apps/web`):** Next.js `16.2.10` (App Router, Server
  Components/Actions, Route Handlers, Turbopack dev), React / React DOM
  `19.2.7`, TypeScript `5.9.3` (strict, `noUncheckedIndexedAccess`).
- **Styling:** Tailwind CSS `4.3.2` CSS-first via `@tailwindcss/postcss` — **no
  `tailwind.config.js`**. Full MD3 token set (BRAND.md §2–§4) declared in
  `app/globals.css` under `@theme`: primary/secondary/tertiary/error families,
  surfaces & neutrals, semantic status colors, the deliberately-small radius
  scale, named spacing tokens, and `--font-sans`.
- **Fonts/icons:** Inter self-hosted via `next/font` (weights 400–900);
  Material Symbols Outlined wired via stylesheet link (CSP allow-listed, flagged
  to self-host later).
- **Structure:** route-group skeleton `(public) (app) (admin) (auth)` + `api/`;
  server-only spine `src/server/{dal,auth,services,db,rate-limit}`, plus
  `src/lib` and `src/components`. DAL/auth/db placeholders marked
  `import "server-only"`.
- **Security-adjacent config:** `next.config.ts` sets CSP, HSTS, `nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and an empty
  `images.remotePatterns` (SSRF-hardening). `proxy.ts` does a coarse
  unauthenticated→`/login` redirect only, with a disclaimer that it is **not**
  the authorization boundary (the DAL is).
- **Scripts:** `dev build start lint typecheck test test:e2e db:migrate
  db:generate db:seed db:studio format`. `build`, `typecheck`, `lint`, `format`
  are real; `test*` and `db:*` are informative placeholders (exit 0) until their
  tooling lands.
- **Demo:** `app/(public)/page.tsx` proves the foundation — Inter, `bg-primary
  text-on-primary`, and a Material Symbol render together.
- **Docs:** `README.md`, this changelog, and `docs/migrations.md`; `.env.example`
  mirrors SPEC §15.1.
