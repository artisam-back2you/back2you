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
- **Docker** — for local Postgres 17 + pgvector, Redis, and MinIO
  (dev services; wired up in a later epic)

## Quickstart

```bash
# from the repo root
pnpm install
pnpm dev            # starts the Next.js app at http://localhost:3000
```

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
