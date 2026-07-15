# AGENT.md — Engineering & Security Playbook for Back2You

Instructions for the AI coding agent building **Back2You** (see `SPEC.md` for scope, `BRAND.md` for
design). Follow these rules for tech stack, structure, conventions, and — most importantly —
**application and security best practices**. When a rule here conflicts with a habit from older
training data, this file wins.

---

## 0. Prime Directives

1. **Security is not optional.** Every input is validated, every query is tenant-scoped, every
   privileged action is authorized server-side and audited. When in doubt, deny.
2. **Use current stable versions.** Pin majors as in §1; before finalizing `package.json`, resolve
   the latest patch (`pnpm outdated`, `pnpm up --latest` within the pinned major) and run
   `pnpm audit`. Do not introduce a dependency that is unmaintained or has known high/critical CVEs.
3. **Authorization lives in the Data Access Layer (DAL), never only in middleware.** Next.js App
   Router `proxy.ts`/middleware has had repeated auth-bypass CVEs (segment-prefetch, dynamic route
   param injection, i18n path bypass). Middleware may redirect for UX, but the real check is in the
   server function that touches data.
4. **Fail closed, log safely.** Generic user-facing errors; detailed server logs with **no secrets or
   PII** (no passwords, tokens, raw embeddings, or full item photos in logs).
5. **Verify your work.** After each unit: typecheck, lint, run tests, and exercise the happy path +
   one edge/abuse case. "It compiles" ≠ "it's correct."

---

## 1. Tech Stack & Versions (pin these)

| Area | Choice | Version (major) |
|---|---|---|
| Framework | Next.js (App Router, Server Components/Actions, Route Handlers) | `^16.2` (16.2.x current) |
| UI runtime | React / React DOM | `^19.2` |
| Language | TypeScript (strict) | `^5.9` |
| Runtime | Node.js LTS | `>=22` |
| Styling | Tailwind CSS (CSS-first `@theme`) + `@tailwindcss/postcss` | `^4.3` |
| ORM | Prisma + `@prisma/client` (Rust-free/ESM) | `^7` |
| DB | PostgreSQL + `pgvector` | PG **17**, pgvector latest |
| Vector encode helper | `pgvector` (npm) | latest |
| Validation | Zod | `^4` |
| Typed env | `@t3-oss/env-nextjs` | latest |
| Password hash | `@node-rs/argon2` (argon2id) | latest |
| Sessions | custom (opaque token + DB) *or* `next-auth@^5` | see SPEC §9 |
| Object storage | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` | `^3` |
| Redis | `ioredis` | `^5` |
| Rate limit | `@upstash/ratelimit` (any Redis) or custom | latest |
| Embeddings | Voyage `voyage-multimodal-3.5` (REST or official TS SDK) | current |
| Maps | `maplibre-gl` | `^5` |
| QR generate | `qrcode` | `^1` |
| Jobs (optional) | `bullmq` | latest |
| Logging | `pino` + `pino-http` | latest |
| Mobile | Capacitor (`core/cli/ios/android`) + MLKit/Camera/Push plugins | `^8.4` |
| Package manager | pnpm | `^10` |
| Tests | Vitest (unit) + Playwright (e2e) | latest |
| Lint/format | ESLint (flat config) + Prettier | latest |

**Notes for the agent**
- Tailwind v4 has **no `tailwind.config.js`** — configure via `@theme` in `app/globals.css`
  (declare the full MD3 token set from `BRAND.md §2`). Use `@tailwindcss/postcss`.
- Prisma 7 is ESM + Rust-free. pgvector is **not** natively typed: model vector columns as
  `Unsupported("vector(1024)")`, enable the extension via a custom migration, and run KNN with
  `$queryRaw`/TypedSQL. Build the HNSW index in migration SQL.
- Next 16: request APIs (`cookies()`, `headers()`, `params`) are **async** — always `await` them.
  Middleware file is `proxy.ts`. Turbopack is the default bundler.
- Keep the Voyage API key, Meta secrets, DB URL, and S3 keys **server-only**. Never expose via
  `NEXT_PUBLIC_*`.

---

## 2. Project Structure (suggested)

```
apps/
  web/                      # Next.js app (frontend + backend)
    app/
      (public)/             # search hub, results, item, claim, tracker landing
      (app)/                # dashboard: inventory, claims, trackers, reports, users, settings
      (admin)/              # superadmin: tenants, system
      (auth)/               # login/logout
      api/                  # route handlers: auth, items, search, claims, trackers, webhooks, health
      globals.css           # Tailwind @theme tokens (BRAND.md)
    src/
      server/
        dal/                # data-access layer: ALL DB access + authz + tenant scoping (server-only)
        auth/               # session, password, rbac policy
        services/           # voyage, storage(s3), maps, messenger, notifications
        db/                 # prisma client singleton
        rate-limit/         # redis limiter
      lib/                  # shared utils, zod schemas, types
      components/           # UI (BRAND.md components)
    prisma/
      schema.prisma
      migrations/           # includes custom pgvector migration
      seed.ts
  mobile/                   # Capacitor project (wraps web; native plugins)
docker-compose.yml
.env.example
prisma.config.ts
```

Mark server-only modules with `import "server-only"` at the top of DAL/service files so they can
never be bundled to the client.

---

## 3. Data Access Layer (the security spine)

- **Single entry point.** UI/route handlers/server actions call DAL functions; they never import the
  Prisma client directly.
- **Every DAL function** starts by resolving the session (`getCurrentUser()`), checking the RBAC
  policy for the action, and injecting `tenantId` into the query. SuperAdmin may operate cross-tenant
  only through explicit admin DAL functions.
- **Tenant isolation is mandatory** on every read and write. A missing `tenantId` filter is a
  security bug, not a style issue. Prefer a helper like `scoped(prisma, ctx)` that always applies it.
- **RBAC policy module:** a central `can(user, action, resource?)` used everywhere; no ad-hoc role
  checks scattered in components.
- **Never trust client-supplied `tenantId`, `role`, `userId`.** Derive from the server session.

---

## 4. Input Validation & Output Encoding

- **Validate at every boundary** (route handlers, server actions, webhooks) with Zod. Parse, don't
  cast. Reject unknown fields (`.strict()`) on sensitive inputs.
- **File uploads:** presigned URLs; enforce allowed content types (`image/jpeg|png|webp`), max size
  (e.g., 10 MB), and verify the real file type server-side (magic bytes) after upload before
  embedding. Generate random storage keys; never use user-supplied filenames as keys.
- **SSRF caution:** the pipeline fetches remote media (Voyage, Meta media URLs). Only fetch from
  allowlisted hosts; never fetch arbitrary user-supplied URLs server-side. This is doubly important
  given Next 16's SSRF advisories around WebSocket upgrades/image optimization — keep
  `next.config` `images.remotePatterns` tight.
- **Output:** rely on React's escaping; never `dangerouslySetInnerHTML` with untrusted data. Sanitize
  any rich text. Set correct `Content-Type` and disable content sniffing.

---

## 5. AuthN / AuthZ / Sessions

- argon2id hashing; verify in constant time; generic login errors (no user enumeration).
- Opaque session tokens; store only the **hash**; `HttpOnly` + `Secure` + `SameSite=Lax` cookies;
  sliding + absolute expiry; rotate on privilege change; destroy on logout.
- **CSRF:** for cookie-authenticated state-changing requests, verify same-origin (`Origin`/`Sec-Fetch-*`)
  and/or a double-submit token. Server Actions get some protection but still validate origin for
  sensitive mutations.
- **Rate limiting** on `/api/auth/login`, search endpoints, webhooks, and tracker registration
  (per-IP + per-identity). Backoff/lockout on repeated login failures.
- **Seed** the admin from env only; `prisma/seed.ts` must be idempotent and must fail if
  `SEED_ADMIN_PASSWORD` is unset. Never commit real credentials.

---

## 6. Secure Defaults & Headers

- Security headers (via `next.config` headers or `proxy.ts`): `Strict-Transport-Security`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (or CSP `frame-ancestors`),
  `Referrer-Policy: strict-origin-when-cross-origin`, a strict **Content-Security-Policy** (script/style/img/connect
  allowlists incl. map tiles + Google Fonts if used; prefer self-hosting fonts), `Permissions-Policy`.
- Cookies: `Secure`, `HttpOnly`, `SameSite`. HTTPS everywhere (Railway provides TLS).
- Secrets only in env / Railway variables. Encrypt per-tenant Meta tokens at rest (app-level
  encryption key in env). No secrets in the client bundle.
- Disable verbose error output in production; return safe error envelopes.
- Keep dependencies patched; enable Dependabot/renovate; CI runs `pnpm audit` and fails on
  high/critical.

---

## 7. Privacy Requirements (product-specific, enforce in code)

- **Masked matches:** search responses to Default users must exclude full images and identifying
  details. Compute the masked projection **server-side**; blur is a UI reinforcement, not the control.
- **Finder ↔ owner brokering:** never expose contact info between users; the platform mediates
  notifications.
- **Messenger identities:** store only a hashed external id; provide opt-out; don't send item photos
  over chat.
- **Retention:** purge `SearchLog.queryImageKey` and raw query images after a short retention window;
  don't retain user search photos indefinitely.
- **Audit** privileged actions; keep audit logs tamper-evident and access-restricted.

---

## 8. Matching & Embeddings (correctness rules)

- Index photos with `input_type="document"`; embed queries with `input_type="query"`; keep
  `output_dimension` consistent (1024) across index + query — **mismatched dims silently break search**.
- Store `embeddingModel` + `embeddedAt`; if the model/dim changes, re-embed (backfill job). Never mix
  vectors from different models/dims in the same index.
- Use cosine (`vector_cosine_ops`) HNSW; convert distance→similarity; apply a tenant-tunable
  threshold; return "no confident match" below it rather than forcing a bad result.
- Handle Voyage failures gracefully (retry with backoff, queue for later); a failed embedding must not
  crash item creation — mark the photo `embeddedAt = null` and retry.
- Rate-limit and batch embedding calls; respect Voyage payload/size limits.

---

## 9. Error Handling, Logging, Observability

- `pino` structured logs with request ids; **redact** `password`, `authorization`, `cookie`, tokens,
  embeddings. Log actor/tenant/action for security events.
- Wrap external calls (Voyage, S3, Meta, DB) with timeouts + retries + circuit-breaking where
  sensible. Surface `/api/health` checks for DB/Redis/storage.
- Optional Sentry with PII scrubbing.

---

## 10. Testing & CI

- **Unit (Vitest):** DAL authz + tenant-scoping (prove cross-tenant access is denied), RBAC policy,
  Zod schemas, matching threshold logic, session/password logic.
- **Integration:** search pipeline against a test Postgres+pgvector (docker), webhook signature
  verification, claim state machine, tracker register→link→notify.
- **E2E (Playwright):** staff logs item → user searches → masked match → claim → collect; tracker
  scan/register.
- **Security tests:** IDOR/tenant-crossing attempts return 403/404; login rate-limit; upload of a
  non-image / oversized file is rejected; SSRF attempt via crafted URL is blocked.
- **CI:** install (frozen lockfile) → typecheck → lint → unit → build → e2e (smoke) → `pnpm audit`.
  Block merge on failures.

---

## 11. Database & Migrations

- Prisma migrations for schema; a **hand-written migration** for `CREATE EXTENSION vector`, the
  `vector(1024)` column, and the HNSW index (Prisma won't manage these).
- Deploy with `prisma migrate deploy`. Never run destructive migrations without a backup step on
  Railway. Add appropriate indexes for `tenantId`, `status`, `category`, `foundAt`, and unique
  constraints (`[tenantId, username]`, tracker `code`, claim `referenceCode`).
- Use transactions for multi-write operations (e.g., issue tracker batch, process claim + item status).

---

## 12. Performance & Scale (pragmatic MVP)

- HNSW index for vector KNN; tune `ef_search` at query time for recall/latency.
- Paginate all lists; stream CSV exports; avoid N+1 (use Prisma `include`/`select` deliberately).
- Cache tenant branding/settings in Redis; invalidate on update.
- Do embedding + notification work off the request path (queue) once volume grows; inline is fine for
  MVP but keep the seam.
- Serve images from object storage via presigned/CDN URLs, not through the app server.

---

## 13. Mobile (Capacitor) Guidance

- MVP wraps the web app; add native bridges for camera (multi-photo), MLKit QR scan, push, geolocation.
- Store the session securely (`@capacitor/preferences` w/ platform secure storage where available);
  never store passwords on device.
- Handle offline photo staging gracefully; upload + embed when back online.
- Keep the mobile surface to the mobile-first journeys: **log found item** and **register tracker**.

---

## 14. Definition of Done (per feature)

A feature is done when: inputs are Zod-validated; access is DAL-authorized + tenant-scoped; mutations
are audited; errors fail closed with safe messages; unit + at least one abuse-case test pass;
typecheck + lint + `pnpm audit` are clean; and it works end-to-end locally (docker-compose + `pnpm dev`)
and on a Railway preview. If any of these is missing, it is not done — say so rather than shipping a
silent gap.

---

## 15. Things NOT to do

- ❌ Enforce authorization only in `proxy.ts`/middleware.
- ❌ Trust client-supplied role/tenant/user ids.
- ❌ Return full item images/details to Default users pre-verification.
- ❌ Hard-code credentials, API keys, or the seed password.
- ❌ Fetch arbitrary user-supplied URLs server-side (SSRF).
- ❌ Mix embedding models/dimensions in one vector index.
- ❌ Use `tailwind.config.js` (v4 is CSS-first) or pin Next/React/Prisma to outdated majors.
- ❌ Log secrets, tokens, passwords, or raw embeddings/photos.
