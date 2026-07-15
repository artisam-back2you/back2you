# Features changelog

A running log of shipped work. Append a new entry (newest first) with each PR.

---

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
