# Features changelog

A running log of shipped work. Append a new entry (newest first) with each PR.

---

## 2026-07-21 — Android CI: debug-APK artifact, gated signed release, white-label branding (issue #56)

Automates Android builds on top of the committed native project (#53) and makes
the shell fully white-labelable. Mobile CI is **separate** from the web
pipeline (`.github/workflows/android.yml`; not in the web required checks).

- **CI `debug` job** — every PR / `develop` push touching `apps/mobile/**`
  (or the workflow itself): JDK 21 + Node 22 + Gradle-cached runner →
  `npm ci` → regenerate icon/splash from `resources/` → `cap sync` →
  `assembleDebug` → **debug APK uploaded as a build artifact** (14 days).
- **CI `release` job (gated)** — `workflow_dispatch` with `release=true` ONLY;
  fails fast without secrets. Decodes the keystore from
  `ANDROID_KEYSTORE_BASE64` (never committed — `*.jks`/`*.keystore` stay
  git-ignored), builds a **signed APK + AAB**, and writes the signing-cert
  **SHA-256 fingerprint** to the run summary — the value to set as
  `ANDROID_CERT_FINGERPRINTS` so App Links verify (#52).
- **White-label templating** — `android/app/build.gradle` now reads
  `CAP_APP_ID` / `CAP_APP_NAME` at build time: `applicationId` plus GENERATED
  `app_name` / `title_activity_main` / `custom_url_scheme` string resources
  (removed from `strings.xml`; Java namespace stays fixed). Release signing
  config likewise comes from `ANDROID_KEYSTORE_*` env only — unset, release
  builds are simply unsigned. The CI workflow exposes id/name/server-URL as
  dispatch inputs.
- **Default brand assets** — new `resources/` source art (icon 1024²,
  adaptive foreground/background pair, splash 2732² light+dark): the Back2You
  white magnifier mark on brand primary `#003d9b`, generated deterministically
  (PIL script, no font deps). `npx @capacitor/assets generate --android`
  renders all 136 density variants into the committed `res/` (replacing the
  Capacitor template art); tenant art swaps in via
  `--assetPath <tenant-resources-dir>`.
- **Verified locally** (toolchain from #53): default build → `aapt` shows
  `app.back2you.mobile` / `Back2You` / brand-blue splash; tenant proof build
  (`CAP_APP_ID=app.acme.lostfound`, `CAP_APP_NAME="Acme Lost+Found"`, purple
  tenant `resources/`) → tenant package + label + purple splash in the APK;
  defaults then restored and rebuilt. The CI `debug` job validates itself on
  this PR (the workflow triggers on its own path); the `release` job runs
  once keystore secrets exist.

## 2026-07-21 — Android: committed native project + reproducible debug build (issue #53)

Turns the `apps/mobile` Capacitor shell (#18) into a buildable Android project.
The **`android/` project is now committed** (reproducible + reviewable builds);
`ios/` stays generated-on-demand.

- **Generated + committed `android/`** (`npx cap add android`, Capacitor 8.4):
  57 source files, ~644 KB — Gradle wrapper (8.14.3) + AGP 8.13, `compileSdk`/
  `targetSdk` 36, `minSdk` 24, package `app.back2you.mobile`. Ignored by the
  committed `.gitignore`: `build/`, `.gradle/`, `local.properties`, and —
  hardened from the template default — `*.jks` / `*.keystore` (release signing
  lives in CI secrets, #56).
- **Manifest permissions** (issue list): `CAMERA` (multi-photo logging + MLKit
  QR), `ACCESS_FINE_LOCATION` + `ACCESS_COARSE_LOCATION` (suggest location),
  `POST_NOTIFICATIONS` (Android 13+ push), `INTERNET` (template). Verified in
  the built APK via `aapt dump badging` (plugin merges add the FCM/receiver
  perms).
- **Cleartext policy:** `capacitor.config.ts` `server.cleartext` is now
  env-driven — `false` by default (https-only), `CAP_DEV_CLEARTEXT=true` is the
  ONLY sanctioned exception for LAN dev against `pnpm dev`
  (`CAP_SERVER_URL=http://<LAN-ip>:3000/m`); documented in the README.
- **Toolchain pinned + documented** (`apps/mobile/README.md`): Node ≥22,
  **JDK 21** (a JRE won't do — Gradle needs `javac`), SDK platform
  `android-36` + build-tools `36.0.0`, wrapper-managed Gradle; full
  no-Android-Studio `sdkmanager` install recipe + build/run commands. New
  `npm run build:android` convenience script; `package-lock.json` committed
  (npm package, outside the pnpm workspace); TypeScript pinned `~5.9.3` (the
  Capacitor 8 CLI's config loader breaks on TS 6).
- **Verified:** `npx cap sync android && ./gradlew assembleDebug` produces
  `app-debug.apk` (32 MB) on this machine from the committed tree; APK package
  id + all five permissions confirmed with `aapt`. **Install/load on a
  device/emulator is NOT verified** (no KVM on the build box) — that half of
  the acceptance is on the native-wiring sub-issue (#54) / first human run.

## 2026-07-21 — Push notifications: device-token registry + real FCM sender (issue #51)

Closes the #13 PUSH-channel stub (part of the #50 Android epic): a tracker
"found" alert can now reach a real device. Backend-only and flag-gated — the
on-device half (Capacitor registration + receipt) is the native wiring
sub-issue (#54).

- **Schema + migration (`20260721150000_push_tokens`, HAND-WRITTEN):** a
  `PushToken` model — `platform (ANDROID|IOS|WEB)`, globally-`@unique` `token`,
  `lastSeenAt`, `@@index([tenantId, userId])` — added to the tenant-`scoped()`
  model list. Hand-written because `prisma migrate dev`'s diff also tries to
  **DROP the hand-managed HNSW vector indexes** (invisible to the schema —
  `Unsupported` type); noted in the migration header as a trap for the next
  schema change.
- **DAL (`src/server/dal/push-tokens.ts`):** `registerPushToken` /
  `revokePushToken` — strictly SELF-scoped (the user id always comes from the
  session, never the body; every query via `ctx.scoped()`). Register is an
  upsert by token (a device that re-logs-in as another user re-homes, not
  duplicates); a foreign-tenant token collision maps to `ConflictError`; revoke
  is a narrowed `deleteMany` (another user's token is simply untouched — no
  oracle). Audited **without the token value** (it's a delivery credential,
  AGENT.md §9); the API never echoes it back.
- **API (`POST`/`DELETE /api/push/register`):** session-gated (DAL),
  same-origin (CSRF), `.strict()` Zod (`{platform, token}` / `{token}`),
  `{data, error}` envelope.
- **Sender (`src/server/services/push.ts`):** real **FCM HTTP v1** sender
  behind an env flag — a **no-op unless** `FCM_PROJECT_ID` +
  `FCM_SERVICE_ACCOUNT_JSON` are set (same pattern as the SMTP/Voyage/Meta
  adapters). OAuth2 access token minted from the service account via a
  self-signed RS256 JWT (node:crypto, no SDK), cached until near-expiry; every
  fetch time-boxed at 5 s (the #33 SMTP rationale). iOS rides through FCM, so
  one sender covers both platforms behind the `PushSender` seam.
- **Dispatcher wiring:** `dispatchOne`'s `PUSH` case now fans out to every
  device the target user registered with the existing **PII-free** payload
  (`referenceCode` + `itemCategory`, values stringified per FCM v1's
  string-data rule). Per-device best-effort: one dead device doesn't block the
  rest; only all-devices-failed leaves the row unsent (retryable). Opt-out
  stays honored upstream (`createNotifications` records no external row).
- **Env:** optional `FCM_PROJECT_ID` / `FCM_SERVICE_ACCOUNT_JSON` (validated
  shape: `client_email` + `private_key`) in `env.ts` + `.env.example`.
- **Tests (Vitest, +22 → 546 green):** schema strictness/bounds/platform
  allowlist; DAL self-scoping (own-tenant pinning, re-home upsert, foreign
  token untouched, ConflictError on cross-tenant collision, SuperAdmin
  bounced, audit-without-token); dispatcher (per-device fan-out, PII-free
  string contract, unconfigured no-op, all-fail leaves unsent, no-devices
  marks sent). **Live-verified** on the real stack: login → register (row
  pinned to tenant+user) → 401 unauthenticated / 403 cross-origin → revoke →
  audit rows carry `{"platform": …}` only, no token.

## 2026-07-21 — Android App Links: host-aware `/.well-known/assetlinks.json` (issue #52)

Serves the **Digital Asset Links** file Android needs to verify App Links, so
scanning a tracker QR (`https://{host}/t/{code}`) or tapping a claim link opens
the mobile app instead of the browser (part of the #50 Android epic; the native
intent-filter half lands with the native wiring, #54).

- **Route (`app/.well-known/assetlinks.json/route.ts`):** public,
  unauthenticated `GET` (Google's verifier can't log in) returning
  `application/json`, `force-dynamic` + `cache-control: public, max-age=3600`.
  Serves the same statement on every tenant host — App Links are per-domain, so
  each tenant custom domain that wants app-open serves it by construction.
- **Statement builder (`src/lib/assetlinks.ts`):** pure/testable
  `buildAssetLinks(packageName, fingerprints)` — emits one `android_app`
  statement (`delegate_permission/common.handle_all_urls`) only when **both**
  `ANDROID_APP_PACKAGE` and `ANDROID_CERT_FINGERPRINTS` are configured;
  otherwise an **empty `[]`** (valid Digital Asset Links JSON that asserts
  nothing — never a 404, never a half-configured statement). Fingerprints are
  comma-separated SHA-256 prints, trimmed, empties dropped, normalized to the
  uppercase canonical form.
- **Env (`src/lib/env.ts` + `.env.example`):** two new optional server vars —
  `ANDROID_APP_PACKAGE` (matches the Capacitor `CAP_APP_ID`, e.g.
  `app.back2you.mobile`) and `ANDROID_CERT_FINGERPRINTS` (from
  `keytool -list -v`; supplied by the native build sub-issue #53/#56).
- **No proxy/CSP change needed:** `.well-known` is not a protected prefix in
  `proxy.ts` (passes through) and CSP applies to HTML, not this JSON response.
- **Tests (Vitest, +7 → 531 green):** unset / package-only / fingerprints-only
  → `[]`; fully configured → well-formed statement; comma-splitting + trimming
  + uppercase normalization; separators-only fingerprint string → `[]`.
  **Live-verified** against the production build: `[]` with the vars unset and
  the full statement (uppercased fingerprint) with them set.

## 2026-07-17 — Report-lost persistence + proactive notify-on-find (issue #46)

Turns the informational `/report-lost` stub into a real flow (SPEC §8.1): a
visitor registers a lost item and — if they leave a contact — is **proactively
notified** when a matching found item is logged. Reuses the matching (#9),
notifications (#13), and guest-upsert (#11) patterns.

- **Schema + migration:** a new `LostReport` model (`LostReportStatus`
  OPEN/MATCHED/CLOSED) with a pgvector `embedding vector(1024)` column, added to
  the tenant-`scoped()` model list. Hand-written migration
  `20260717120000_lost_reports` (extension guard → enum → table → indexes → FKs →
  HNSW `vector_cosine_ops` index), per `docs/migrations.md`.
- **DAL (`src/server/dal/lost-reports.ts`):** PUBLIC `createLostReport(tenantId,
  input)` — anonymous like search/claims (explicit tenant id); upserts a guest
  `DEFAULT` reporter when a contact is given (unusable password), mints an
  `LR-XXXX-XXXX` reference, and embeds the description best-effort (Voyage
  `document`; a Voyage outage leaves `embeddedAt = null`, retryable). SYSTEM
  `matchLostReportsForItem({itemId, tenantId})` — cosine KNN of the new item's
  photo embeddings against OPEN, opted-in reports; over the similarity floor it
  marks the report MATCHED (compare-and-swap, so a re-embed can't double-notify)
  and notifies the reporter **PII-free** (only the report's own reference + the
  found item's category — never the finder, a photo, or an exact location).
  BEST-EFFORT and never throws.
- **Hook:** the photo-attach path (`item-photos.ts`) calls
  `matchLostReportsForItem` after a photo embeds — best-effort, never blocks
  attach. Notify helper `notifyLostReportMatch` added to the dispatcher.
- **API + UI:** `POST /api/report-lost` (public; tenant resolved by host/`?t=`,
  same-origin CSRF, rate-limited, Zod) and a real `ReportLostForm` on
  `/report-lost` (category, description, optional contact, notify opt-in →
  reference confirmation).
- **Tests (Vitest, +10 → 506 green):** the schema (strict/bounds) and the DAL
  (create persists tenant-scoped + guest upsert + best-effort embed via seam;
  match notifies + marks MATCHED with a PII-free payload, respects the similarity
  floor, never-throws on a raw-query failure, no cross-tenant match). Raw SQL is
  seamed via injected `$queryRaw`/`$executeRaw` (the search.ts test pattern).
  `typecheck`, `lint` pass. Live pgvector/KNN validated by the CI e2e stack.

## 2026-07-17 — Admin user management (issue #45)

Closes the one material MVP-vs-SPEC gap (AC#5, §2 RBAC matrix, §8.2 `/users`,
§10.6 `/api/users`): a tenant **Admin** can now invite/create users, assign
roles, and deactivate them — own-tenant only. The `user:manage` RBAC action
existed but was never enforced; this wires it end to end.

- **DAL (`src/server/dal/users.ts`):** `listTenantUsers` / `createTenantUser` /
  `updateTenantUser` — all gated by `user:manage` (Admin+) and routed through the
  tenant-scoped facade (`ctx.scoped().user`), so a query can never touch another
  tenant. Security invariants: `passwordHash` is **never** selected into a return
  value (a `USER_SELECT` projection + `toView` guarantee it); a tenant Admin can
  only assign ADMIN/STAFF/DEFAULT (the Zod enum omits SUPER_ADMIN); a foreign
  path id → `NotFoundError` (no cross-tenant oracle); the **last active admin**
  can't be demoted or deactivated (lockout guard); the temp password is
  argon2id-hashed; every mutation audited.
- **Schema (`src/lib/schemas/user.ts`, isomorphic):** `.strict()` create/update
  contracts — assignable-role enum (no SUPER_ADMIN), username/name/email bounds,
  min-12 temp password; unknown keys (e.g. `tenantId`/`passwordHash`) rejected.
- **API (`app/api/users`):** `GET/POST /api/users`, `PATCH /api/users/:id` —
  same-origin (CSRF) on mutations, Zod first-pass, authorization in the DAL,
  `{ data, error, meta }` envelope.
- **Page (`app/(app)/users` + `components/users/UsersManager`):** Admin-only
  (Staff/Default bounced to `/dashboard`) — a create-user form + a table with
  inline role select and activate/deactivate; you can't change your own row.
  "Users" added to the dashboard nav (`adminOnly`).
- **Tests (Vitest, +18 → 514 green):** the DAL (Staff/Default denied on every fn,
  SuperAdmin bounced, own-tenant isolation → NotFound, unique-username conflict,
  role change + deactivate, last-admin lockout, `passwordHash` never returned,
  password hashed not plaintext) and the schema (strict, role allowlist, bounds).
  The in-memory Prisma double now stamps `createdAt` on create (mirrors
  `@default(now())`). `typecheck`, `lint` pass.

## 2026-07-17 — Mobile app (Capacitor) — verifiable slice (issue #18)

The Capacitor MVP scaffold + native bridge (SPEC §3, §13, §17.4; AGENT.md §13).
The app WRAPS the web app (no duplicated UI) and adds native bridges for the two
mobile-first journeys — log a found item (camera) and register a tracker (QR
scan) — plus push, geolocation, and secure on-device storage. Builds on inventory
(#8), trackers (#12), notifications (#13), and auth.

> **Scope:** this is the verifiable slice. The web bridge, `/m` entry, PWA
> manifest, and Capacitor config are implemented + verified; the actual **native
> iOS/Android build is NOT verified here** (needs Xcode / Android SDK / a device)
> — documented in `apps/mobile/README.md`.

- **Native bridge (`src/lib/native-bridge.ts`, DEPENDENCY-FREE):** the one
  abstraction the web UI calls for device capabilities. It reads the injected
  `window.Capacitor` runtime (`.Plugins.*`) when in the native shell and a WEB
  fallback otherwise — so every screen works in a plain browser AND the app, and
  the web bundle carries no native code. `isNativePlatform`/`getPlatform`/
  `capabilities`, `getCurrentPosition` (native Geolocation | `navigator.geolocation`
  | null), `scanBarcode` (native MLKit | null → manual entry), `deviceStore`
  (native `Preferences` | `sessionStorage` — **never a password**, SPEC §9),
  `registerForPush` (native only). Isomorphic-safe (guards `window`/`navigator`).
- **`apps/mobile/` Capacitor shell (standalone, NOT in the web workspace):**
  `capacitor.config.ts` loads the deployed `/m` via `server.url` (or a bundled
  `www/` for offline-first); `package.json` pins Capacitor `^8.4` core/cli/ios/
  android + the plugins (camera, `@capacitor-mlkit/barcode-scanning`, push,
  geolocation, preferences, filesystem); a README with the `cap add ios/android`
  steps. Excluded from the pnpm workspace (`pnpm-workspace.yaml` `!apps/mobile`)
  so its native deps never touch the web lockfile / web CI.
- **White-label templating:** `CAP_APP_NAME`/`CAP_APP_ID`/`CAP_SERVER_URL`
  template the native app per tenant at build; the PWA
  `app/manifest.webmanifest` is **host-templated** — the installed-app name comes
  from the tenant resolved by Host (`?t=` honored for dev).
- **`/m` mobile-first entry (`app/(public)/m` + `components/mobile/MobileHome`):**
  a touch-first hub linking the two journeys (reusing the existing responsive
  flows) with capability-aware affordances. Reads the bridge via
  `useSyncExternalStore` (SSR-safe, no hydration mismatch). Root layout gains the
  manifest link + `appleWebApp` + `viewport-fit=cover` (safe areas).
- **Tests (Vitest, +11 → 492 green):** the bridge — platform detection (web vs
  injected native), capability matrix, geolocation (browser + native plugin +
  denial), barcode (web null + native value), and `deviceStore` (sessionStorage
  vs Preferences plugin). `typecheck`, `lint`, `build` pass.
- **Live-verified** against the running app: `/m` renders the mobile hub (both
  journeys + search); `GET /manifest.webmanifest` returns valid
  `application/manifest+json` linked from `<head>`, and is **templated per tenant**
  (`Back2You` by default → `Back2You Demo` for `?t=demo`). Native build unverified
  (noted above).

## 2026-07-17 — Deployment (Railway) & health probes (issue #21)

The deploy story (SPEC §16, §10.8, §17.10; AGENT.md §14): config-as-code for
Railway, real liveness/readiness probes, pre-deploy migrations, and the
white-label deploy modes.

- **Readiness probe (`app/api/health/route.ts` + `src/server/services/health.ts`):**
  `/api/health` now verifies the app can actually serve — DB (`SELECT 1`), Redis
  (`PING`), and object storage (`HeadBucket`) checked **in parallel**, each bounded
  by a 3 s timeout so one hung dependency can't hang the probe. 200
  `{ status: "ok", checks }` when all respond, 503 `{ status: "degraded", checks }`
  otherwise — so Railway (`healthcheckPath: /api/health`) only cuts traffic to a
  release that's genuinely ready (zero-downtime). Failures are collapsed to a SAFE
  category (`timeout`/`unreachable`) — a raw error can carry a host/connection
  string, so it's never surfaced. Each check has a `deps` seam for tests.
- **Liveness probe (`app/api/health/live/route.ts`):** process-up only, always
  200 — a transient DB/Redis blip won't trigger a container restart (that's
  readiness's job). Surfaces only the non-sensitive `NODE_ENV`.
- **Storage readiness (`services/storage.ts`):** added `pingStorage()`
  (`HeadBucket`) in the one module that holds the S3 client.
- **`railway.json`:** Nixpacks build (`pnpm build`; frozen install auto), start
  `pnpm start`, `preDeployCommand: pnpm db:deploy` (runs `prisma migrate deploy`
  — core schema + the `enable_pgvector` extension + HNSW index migrations —
  BEFORE the release takes traffic), `healthcheckPath: /api/health`,
  `restartPolicyType: ON_FAILURE`. The seed stays a one-off (`railway run pnpm
  db:seed`), never per-deploy.
- **README — Deployment (Railway):** the service topology (web + pgvector
  Postgres + Redis + S3/MinIO + optional BullMQ worker), build/start/release,
  **secrets only via Railway variables** (never committed), the health/zero-downtime
  wiring, and the two **white-label deploy modes** — single multi-tenant
  (host-based, the default; tenants resolved by Host, branding per-request) vs
  per-tenant dedicated (separate service/DB, templated app-name/manifest for hard
  isolation).
- **Tests (Vitest, +4 → 470 green):** the readiness aggregator (all-ok → ready,
  any-down → degraded, hung dependency → `timeout`, and the no-leak invariant: a
  raw `postgres://user:pass@host` error never appears in the response). Plus 2 new
  e2e probes. `typecheck`, `lint`, `build` pass.
- **Live-verified** against the docker stack: `/api/health/live` → 200; readiness
  → 200 with `database`/`redis`/`storage` all `ok`; **stopping Redis flipped
  readiness to 503 `degraded`** with `redis: { ok: false, error: "unreachable" }`
  (no connection string leaked) and the DB/storage checks still green; restarting
  Redis returned it to 200. e2e health suite green.
- **Not verifiable here:** an actual Railway deploy needs an account, so it's
  validated by the probes + config structure, not a live cutover (noted in the
  README).

## 2026-07-17 — Security hardening & headers (issue #19)

Cross-cutting hardening (SPEC §11; AGENT.md §4/§15). The header/CSP baseline
from #1/#7 was already solid, so this tightens the real gaps: a single-source
CSP, cross-origin isolation headers, a redacting structured logger, a reusable
SSRF guard, and Dependabot — with live header/error assertions.

- **CSP single source (`src/lib/security/csp.ts`):** the CSP + all security
  headers now live in ONE dependency-free module imported by both
  `next.config.ts` (build-time) and `maps/style.ts` (the map hosts) — so the CSP
  `connect-src`/`img-src` can no longer drift from the map-provider allowlist
  (previously a comment-only invariant; now `MAP_PROVIDER_HOSTS` is the shared
  constant, enforced by `csp.test.ts`).
- **New headers:** `Cross-Origin-Opener-Policy: same-origin` (severs opener /
  XS-Leaks), `Cross-Origin-Resource-Policy: same-origin` (blocks cross-origin
  embedding of our responses), `X-DNS-Prefetch-Control: off`. COEP is
  intentionally omitted (would break cross-origin map tiles / the Google-hosted
  icon font). `script-src` stays `'self'` (no `unsafe-inline`/`eval`).
- **Redacting logger (`src/server/services/logger.ts`):** the codebase had no
  logger (8 raw `console.*` sites). Added a small structured JSON logger (no pino
  dependency) that redacts secret-looking keys recursively
  (`password/secret/token/authorization/cookie/api-key/credential/embedding/
  signature/session`) and logs errors by MESSAGE ONLY — never a stack or the raw
  error, so internals can't leak into logs. Wired into all rate-limiters + the
  notifications dispatcher.
- **Reusable SSRF guard (`src/lib/security/ssrf.ts`):** `assertAllowedHttpUrl`
  (https + host-allowlist + subdomain) with defense-in-depth private/loopback/
  link-local rejection (blocks the cloud-metadata `169.254.169.254` and internal
  pivots) for any future fetch of an externally-influenced URL. The app fetches
  only fixed hosts today (Voyage/S3/maps) and `images.remotePatterns` stays `[]`;
  this is the preventative control + its test (#14's Meta allowlist is a
  specialised instance of the same shape).
- **Safe error envelopes:** already masked (`response.ts` — unknown throwables →
  generic INTERNAL, `TENANT_SCOPE` masked, no stack serialized); this adds the
  live e2e assertion that a malformed request yields no stack/internal leak.
- **`.github/dependabot.yml`:** weekly grouped npm + github-actions updates
  (labels `dependencies`/`ci`), complementing #20's `pnpm audit` gate.
- **Scoped deferrals (transparent):** Meta-token at-rest encryption is already
  delivered by #14 (`crypto.ts`, PR #40) — not duplicated here. Dropping
  `style-src 'unsafe-inline'` (needs per-request nonces + refactoring React
  attribute styles) and self-hosting Material Symbols to drop the Google Font
  hosts are left as follow-ups (documented in `csp.ts`).
- **Tests (Vitest, +15 → 423 green):** the CSP (locked directives, no script
  unsafe-inline, map-host lockstep), the header set (COOP/CORP/DNS-prefetch +
  baseline), the redactor (recursive/cycle-safe/truncation, message-only error
  logs), and the SSRF guard (metadata IP, private hosts, non-https, off-allowlist,
  subdomain-suffix bypass). Plus 2 new e2e security assertions. `typecheck`,
  `lint`, `build` pass.
- **Live-verified** against the running app: every security header is present on
  `/login` (CSP with the single-source directive string, HSTS, nosniff,
  X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, **COOP/CORP
  same-origin, X-DNS-Prefetch-Control off**), `X-Powered-By` absent, and the full
  9-test e2e security suite (incl. the new header + safe-envelope checks) passes.

## 2026-07-17 — Messenger / WhatsApp bot (issue #14)

Zero-install search from Meta Messenger + WhatsApp (SPEC §10.7, §11, §17.6;
AGENT.md §4/§6/§7). Signature-verified webhooks route an inbound message to its
tenant, run the existing masked search, and reply with masked matches + a deep
link — never a photo or PII. Builds on matching (#9), search masking (#10),
notifications (#13), and tenant settings (#15). **Platform-app model:** ONE app
secret + verify token (env) serve all tenants; per-tenant Page/WA access tokens
live encrypted in the DB and route by Page-id / phone-number-id.

- **Crypto (`server/services/crypto.ts`, from scratch — the codebase had no HMAC
  or AES before):** AES-256-GCM `encryptSecret`/`decryptSecret` for tokens at
  rest (self-describing `v1:iv:tag:ct` envelope; GCM auth makes any tamper
  throw), `verifyMetaSignature` (HMAC-SHA256 over the RAW body vs
  `X-Hub-Signature-256`, constant-time, fail-closed), and `hashExternalId`
  (SHA-256, channel-scoped) so we store ONLY a hash of a PSID/phone. The AES key
  is derived from a new optional `TOKEN_ENCRYPTION_KEY` via SHA-256.
- **Isomorphic Meta layer (`lib/meta.ts`, PURE):** `parseMessengerWebhook` /
  `parseWhatsAppWebhook` (defensive, total — unknown shapes → []; echoes
  ignored), the GET `handshakeChallenge`, `buildDeepLink`, and `buildReplyText`
  — which consumes ONLY the `MaskedMatch` projection, so a reply can't leak PII
  by construction. Plus `parseStoredMeta`/`metaConfigView` for the config.
- **SSRF-guarded Graph HTTP (`server/services/meta-graph.ts`):** media is fetched
  ONLY from an allowlisted Meta host (`*.fbcdn.net` / `*.fbsbx.com` /
  `graph.facebook.com`) — an attacker-supplied webhook media url to any other
  host (or the cloud-metadata IP) is refused BEFORE any request — with an
  AbortController timeout + 12 MB cap. The Send API host is fixed. Best-effort
  (returns false, never throws) so a dead endpoint can't fail the webhook path.
- **Orchestration (`server/services/messenger.ts`):** routes a Page-id/
  phone-number-id → tenant (reads `settings.meta`, decrypts the send token),
  records the HASHED identity, rate-limits per sender, runs `searchByText`/
  `searchByImage` (channel-tagged), and replies. Never throws onto the 200-to-Meta
  path.
- **Webhooks (`app/api/webhooks/{messenger,whatsapp}`):** GET handshake +
  signature-verified POST. EXEMPT from same-origin/CSRF (external callers) — the
  HMAC IS the auth; a bad/missing signature is 401 and never processed.
- **Config (`dal/meta-config.ts` + `app/api/settings/meta` + `SettingsMeta`
  form):** Admin (`branding:edit`), own-tenant. Tokens are encrypted BEFORE
  persist and **no getter ever returns one** (only routing ids + `has*` booleans);
  setting a token requires `TOKEN_ENCRYPTION_KEY`; config merges into
  `settings.meta` preserving other keys. Added to the `/settings` page.
- **Rate limit (`server/rate-limit/messenger.ts`):** per channel + HASHED sender,
  fails open.
- **Reactive by design (privacy):** because SPEC §11 stores only a *hashed*
  external id, we can't recover a PSID/phone to *proactively* chat a user — so the
  bot replies to inbound only, and the #13 MESSENGER/WHATSAPP dispatch stub is
  left as the documented seam (proactive chat would require storing the raw id).
- **Tests (Vitest, +56 → 464 green):** crypto (roundtrip, tamper, HMAC accept/
  reject, hashing), payload parsing + reply PII-safety, SSRF allowlist + byte cap
  + Send shapes, the orchestration flow (routing, hashed-id storage, rate-limit,
  image + SSRF-degrade), the config DAL (RBAC, own-tenant, encryption gate,
  settings-merge, no token echo), and the webhook handler (signature reject →
  401, handshake, valid → 200). `typecheck`, `lint`, `build` pass.
- **Live-verified** against Postgres: GET handshake echoed the challenge (wrong
  token → 403); POST with no/bad signature → 401; configuring a tenant's Page
  token stored it ENCRYPTED at rest (`v1:…` — plaintext absent) and the getter
  returned only `hasPageToken`; a correctly-signed text webhook → 200 recorded a
  `MESSENGER/TEXT` `SearchLog` for the routed tenant, and the stored
  `MessengerIdentity.externalId` was the SHA-256 hash — never the raw PSID.

## 2026-07-17 — Testing & CI pipeline (issue #20)

The Definition-of-Done gate (SPEC §17.10; AGENT.md §10, §14). The per-feature
unit suites already ship with each epic (408 tests across 44 files); this epic
adds the CROSS-CUTTING harness that enforces them — a GitHub Actions pipeline
plus a Playwright e2e + security smoke against a real stack.

- **CI (`.github/workflows/ci.yml`):** two required jobs on every PR + push to
  `develop`/`main`, cancel-in-progress per ref, least-privilege `contents: read`.
  - **`quality`** (service-free — unit tests mock Prisma, `next build` skips env
    validation): install (frozen lockfile) → **typecheck → lint → unit → build →
    `pnpm audit --audit-level=high`**. The audit gate fails the build ONLY on a
    HIGH/CRITICAL advisory (moderate/low are reported, not blocking), and runs
    last so a red audit can't mask a code failure.
  - **`e2e`**: brings up the repo's own `docker-compose` (pgvector Postgres +
    Redis + MinIO + bucket init) — reused deliberately so MinIO's server command
    and bucket creation work exactly as in dev (bare GH service containers can't
    override the MinIO entrypoint) — then `migrate deploy` + `seed`, installs the
    Chromium browser, builds, and runs the Playwright suites. The HTML report is
    uploaded as an artifact on failure. Make both jobs **Required checks** in
    branch protection to block merge on any failure.
- **Playwright (`apps/web/playwright.config.ts`):** runs the SUITES against a
  real built app (`pnpm start`) wired to the live stack. Because they share one
  database they run **serially** (`workers: 1`); the port/host are overridable
  (`E2E_PORT`/`E2E_BASE_URL`) for a dev whose 3000 is taken. `use.extraHTTPHeaders`
  sets a same-origin `Origin` so API-level requests pass the CSRF guard by default
  (the security suite overrides it to prove cross-origin rejection).
- **E2E happy-path (`tests/e2e/claim-flow.spec.ts`):** the full lifecycle over
  Postgres — staff logs a found item → a public user searches (text/FTS path,
  which works WITHOUT a Voyage key) and gets a **masked** match (asserts the
  projection is exactly `ref/confidence/similarity/category/area/foundAt` — no
  name/photo leak) → initiates a claim (item reserved → `PENDING_CLAIM`) → staff
  verify → approve → collect → the item is **RETURNED**.
- **Security smoke (`tests/e2e/security.spec.ts`):** live HTTP assertions of the
  boundaries the unit suites cover in isolation — unauthenticated staff API is
  fail-closed (401), a cross-origin mutation is CSRF-rejected (403), the
  per-username login **lockout** returns 429, upload presign rejects a non-image
  content-type AND an oversized file (400), a tenant **Admin is denied the
  SuperAdmin API** (403), and a foreign/unknown item id yields **404** (no IDOR
  existence oracle — the rigorous cross-tenant proof stays in `dal/scoped.test.ts`).
- **Browser smoke (`tests/e2e/smoke.spec.ts`):** the app boots and serves — the
  login page renders, `/dashboard` is gated for anonymous visitors, and a staff
  user logs in through the real form and lands in the authenticated shell.
- **Wiring:** `@playwright/test` devDependency; `test:e2e` now runs `playwright
  test` (was a placeholder); shared `tests/e2e/helpers.ts` reads the same
  `SEED_ADMIN_*` env as `prisma/seed.ts` so CI and local stay in lockstep.
- **Verified locally** against the docker stack (Postgres/Redis/MinIO): `pnpm
  typecheck`, `lint`, `build`, and the **408-test** unit suite pass; the full
  **11-test** Playwright suite (happy-path + security + browser smoke) passes
  against the built app; `pnpm audit --audit-level=high` is green (2 moderate, 0
  high/critical). Note: e2e login volume is well under the per-IP throttle on a
  fresh Redis (CI); repeated local runs within 15 min can trip it — `docker
  compose exec redis redis-cli flushall` resets it.

## 2026-07-16 — Trackers: QR ownership pre-tagging (issue #12)

QR ownership pre-tagging (SPEC §5.1, §7, §10.5, §17.4; AGENT.md §7, §11). Admins
issue tracker batches; a user registers ownership by scanning; staff link a
tracker found on an item and the owner is auto-notified — with finder↔owner
contact fully BROKERED. Stacks on notifications (#13; the `notifyTrackerLinked`
seam), inventory (#8), and auth.

- **Lifecycle + code format (`src/lib/tracker-status.ts`, isomorphic, PURE):** the
  SPEC §5.1 `TrackerStatus` machine (`UNREGISTERED→ACTIVE→REPORTED_LOST↔ACTIVE`,
  `ACTIVE|REPORTED_LOST→RECOVERED`, any→`DISABLED` terminal) with per-ACTION
  source states (`register`/`markFound` both target ACTIVE but only `register` is
  legal from UNREGISTERED) — enforced in the DAL, mirrored by the UI. Plus the
  `B2Y-XXXX-XX` code format over an unambiguous Crockford-base32 alphabet
  (no I/L/O/U) with `formatTrackerCode`/`isTrackerCode`/`normalizeTrackerCode`.
- **Trackers DAL (`src/server/dal/trackers.ts`):** `issueTrackerBatch` (Admin
  `tracker:issue`; N cryptographically-random codes, each collision-checked
  GLOBALLY since codes resolve by bare URL, minted in one transaction, audited),
  `getPublicTracker` (ANONYMOUS masked view — status + registered + tenant name,
  NEVER the owner/item/contact), `registerTracker` (own-tenant + compare-and-swap
  UNREGISTERED→ACTIVE; a foreign code → NotFound, no cross-tenant oracle),
  owner-only `reportTrackerLost`/`markTrackerFound`, staff `linkTrackerToItem`
  (`tracker:link`; records `linkedItemId` + fires `notifyTrackerLinked`,
  best-effort/PII-free), and the SYSTEM `recoverTrackersForItem` hook.
- **RECOVERED on collection:** `processClaim` now recovers any tracker linked to a
  collected item (best-effort — a tracker update can never fail the claim it rides
  on), closing the loop from link-on-find to return.
- **RBAC:** added `tracker:link` (Staff+) to the central matrix + its independent
  conformance row; `tracker:issue` (Admin) / `tracker:register` (all) already
  existed.
- **QR (`src/server/services/tracker-qr.ts`):** server-side `qrcode` PNG encoding
  `https://{host}/t/{code}` for a printable sheet; `GET /api/trackers/:code/qr` is
  Staff-gated + tenant-scoped so it isn't an open generator.
- **Rate limiting (`src/server/rate-limit/trackers.ts`):** registration throttled
  per IP (sliding window, fails OPEN) to blunt mass-registration of issued codes.
- **API (SPEC §10.5):** `POST /api/trackers/batches` (Admin), `GET /api/trackers`
  (staff grid) + `GET /api/trackers/mine` (own), `GET /api/trackers/:code`
  (public resolve), `POST /api/trackers/:code/{register,report-lost,found,link}`,
  and `GET /api/trackers/:code/qr` — same-origin (CSRF) on every mutation.
- **UI:** the PUBLIC `/t/[code]` landing (register / masked status; a finder is
  told the platform brokers, never shown the owner) and the `/trackers` dashboard
  (register-by-code, "my tags" with report-lost/found, Admin batch issuance with
  printable QR, Staff tenant grid + link-to-item). "Trackers" added to the nav.
- **Tests (Vitest, +35 → 392 green):** the state machine + code format, the schemas, the DAL
  (issuance RBAC + unique/well-formed codes, public masking = no owner leak,
  own-tenant registration + CAS, owner-only loss transitions, staff link +
  cross-tenant NotFound, system recovery leaves other items untouched + never
  throws), and the QR PNG (magic bytes). The fake Prisma gained `{ in: [...] }`
  where-matching. `typecheck`, `lint`, `build` pass. (Live-stack verification
  against Postgres + Redis still recommended before merge.)

## 2026-07-16 — SuperAdmin console (issue #17)

The platform-operator console (SPEC §2, §8.3, §10.6; AGENT.md §3) — cross-tenant
provisioning, configuration, and a global system view, all OUTSIDE any single
tenant scope. Builds on the DAL/RBAC spine (#4), theming (#15, for branding
defaults), and auth.

- **Admin DAL (`src/server/dal/admin/tenants.ts`, `.../admin/system.ts`):** all
  functions are **SuperAdmin-gated** (`requireSuperAdmin`) and operate on the RAW
  client with an explicit tenant id — never `scoped()` (SuperAdmin has
  `tenantId = null`), exactly as AGENT.md §3 mandates for cross-tenant reach.
  `adminListTenants`/`adminGetTenant` (+ usage counts), `adminCreateTenant`
  (unique slug → `ConflictError`; seeds reference branding + default plan),
  `adminUpdateTenant` (merges `plan`/feature-flags into `settings` while
  PRESERVING other keys like office hours/thresholds), and
  `adminSetTenantDisabled` (soft-delete via `disabledAt`). Every mutation is
  audited (actor = SuperAdmin, target tenant in `entityId`). `adminSystemInfo`
  reports the embedding model/dimension, integration booleans, and rollup counts
  — read from the validated `env`, so **no secret is ever surfaced**.
- **Plan + feature flags (`src/lib/schemas/admin.ts`, isomorphic):** `plan`
  (`free`/`pro`/`enterprise`) and a known feature-flag set (`trackers`,
  `messenger`, `mobile`) live in `Tenant.settings`. `.strict()` create/update
  schemas — a slug is URL-safe, a host is a bare hostname (no scheme), an unknown
  flag or key is rejected.
- **API (`app/api/admin/**`):** `GET/POST /api/admin/tenants`,
  `GET/PATCH /api/admin/tenants/:id`, `POST /api/admin/tenants/:id/status`
  (enable/disable), `GET /api/admin/system` — same-origin (CSRF) on every
  mutation; authorization lives in the DAL.
- **Console (`app/(admin)/**`):** a dedicated `(admin)` layout that **gates the
  whole `/admin` tree to SUPER_ADMIN** before any chrome renders (own minimal
  shell — it sits outside tenant scope), `/admin/tenants` (list + provision),
  `/admin/tenants/[id]` (configure name/host/plan/flags + enable/disable + usage),
  and `/admin/system` (embedding config, integration status, platform counts).
- **Tests (Vitest, +16 → 408 green):** the headline security AC — Admin/Staff/
  Default are denied on **every** admin function — plus provisioning (unique slug,
  reference-branding default, audit), the settings merge (flags/plan updated,
  other keys preserved), disable/enable, usage counts, and the `.strict()`
  schemas (slug/host/plan/flag validation). `typecheck`, `lint`, `build` pass.
  (Live-stack verification against Postgres still recommended before merge.)

## 2026-07-16 — Notifications (in-app / email / push seam) (issue #13)

The notification dispatch layer (SPEC §5.2, §7, §11; AGENT.md §7) — the delivery
mechanism for claim updates (and, via a seam, tracker "found" alerts). Wired into
the now-merged claims flow (#11). Foundation-only deps.

- **Schema:** a `20260716120000_user_notification_opt_out` migration adds
  `User.notificationOptOut` (honored for OUTBOUND channels; in-app is always
  recorded — SPEC §7).
- **Contract (`src/lib/notifications.ts`, isomorphic):** the notification types +
  PII-safe payload shapes (only a masked reference code / category / status —
  never a name, contact, exact location, or photo) and the display renderers
  (`describeNotification`, `emailContent`). The renderers read ONLY those safe
  fields, so they can't leak even if a caller over-supplies.
- **DAL (`src/server/dal/notifications.ts`):** SYSTEM `createNotifications` fans a
  notification out to channels for a target user, pinned to that user's tenant,
  dropping external channels for an opted-out user. USER `listMyNotifications` /
  `unreadNotificationCount` / `markNotificationRead` / `markAllNotificationsRead`
  are strictly self-scoped (you only ever touch rows where `userId = you`).
- **Dispatcher (`src/server/services/notifications.ts`):** per-channel adapters —
  IN_APP (the row is the delivery), EMAIL (real, via nodemailer, gated behind the
  SMTP flag → Mailpit in dev), and PUSH / MESSENGER / WHATSAPP **stubs** that emit
  the defined outbound payload contract for the Capacitor app (#18) and Meta bot
  (#14). Delivery is BEST-EFFORT — a channel failure marks nothing sent and never
  propagates (a claim action can't fail because an email bounced). `notifyNewClaim`
  / `notifyClaimStatusChange` / `notifyTrackerLinked` (the #12 seam) build the
  safe payloads. The `enqueue`/inline dispatch keeps the queue seam for later.
- **Claim wiring:** `initiateClaim` now alerts staff (in-app) + the claimant
  (email "received"); `processClaim` emails the claimant on every status change —
  all best-effort, never blocking the claim.
- **API + UI:** `GET /api/notifications` (self feed + unread count), `POST
  /api/notifications/:id/read`, `POST /api/notifications/read-all` (same-origin);
  a `NotificationBell` in the dashboard top nav (polled unread badge, dropdown
  list, mark one / all read) rendering server-derived, PII-free copy.
- **Tests (Vitest, +15 → 299 green):** payload/copy PII-safety, channel
  classification, fan-out + opt-out, self-scoped list/mark/unread, and the
  dispatcher (email seam, opt-out suppression, best-effort never-throws, stub
  channels marked sent). `typecheck`, `lint`, `build` pass.
- **Live-verified** against Postgres + Mailpit: the new migration applied;
  initiating a claim created a staff in-app "New claim" (unread badge) AND emailed
  the claimant; verify→approve produced further **PII-free** status emails
  ("Your claim on a wallet (CLM-…) has been approved" — no name/contact); marking
  read cleared the unread count; and after setting the claimant's opt-out, a
  further status change sent **no email** while still recording the in-app row.

## 2026-07-16 — White-label theming (issue #15)

Runtime white-labeling (SPEC §8.2, §17.7; BRAND.md §8; AGENT.md §12). A tenant
Admin overrides a constrained brand set — three source colors + logo + name +
font — and the full MD3 role palette is DERIVED, contrast-validated, cached, and
injected per request by host. Neutrals, surfaces, radius, spacing, and the type
scale stay fixed for consistency. Builds on the DAL/RBAC spine (#4) and tenant
resolution.

- **Theming engine (`src/lib/theme.ts`, isomorphic, PURE):** hex parsing, an
  MD3-style tonal-palette generator (`tone`), WCAG relative-luminance + contrast
  math, and `buildThemeVariables` — which derives the container/on-/fixed roles
  for `primary`/`secondary`/`tertiary` from each source color (the tenant never
  hand-picks 40+ hexes). `on-<role>` is fixed white (matching the reference
  theme), so `checkContrast` — the save gate — rejects any source color that
  can't carry white text at WCAG AA. `themeToCss`/`buildTenantStyle` emit the
  `:root { … }` override and are injection-proof BY CONSTRUCTION: only whitelisted
  variable names + `#rrggbb`-validated values are ever written, so a stored value
  can never break out of the declaration. Same engine runs server-side (inject +
  gate) and client-side (live preview) — one source of truth.
- **Input contract (`src/lib/schemas/tenant.ts`, isomorphic):** `hexColorSchema`,
  `brandColorsSchema`, and `updateBrandingSchema` — `.strict()` so a tenant can
  never smuggle `slug`/`host`/`settings`/`disabledAt` through the branding
  surface; the logo URL is constrained to `https://` or a same-origin path (a
  `data:`/`javascript:` URL is rejected); the font family is an allowlist enum.
- **Branding DAL (`src/server/dal/tenants.ts`):** `getMyTenantBranding` /
  `updateMyTenantBranding` — Admin+ (`branding:edit`), OWN-TENANT-ONLY (the
  `Tenant` row is keyed by `id`, deliberately not in `scoped()`, so every query
  is pinned to `ctx.tenantId`; a foreign path id → `NotFoundError`, no
  cross-tenant write or existence oracle). The contrast gate and Zod both run at
  this boundary; the change is audited and the branding cache invalidated.
- **Branding cache (`src/server/services/branding-cache.ts`):** read-through
  Redis (`b2y:branding:{tenantId}`, 300 s TTL) reusing the shared limiter
  connection, invalidated on save. FAILS OPEN — any Redis problem degrades to a
  direct DB read and a DB failure returns `null`; a skin issue can never take a
  page down (worst case = the reference theme).
- **Injection (`components/theme/TenantThemeStyle.tsx` in the root `<head>`):**
  resolves the tenant by host, reads cached branding, and emits the scoped
  `<style>` LAST so its `:root` wins over globals.css. Renders nothing for the
  reference theme; fails silent on any error.
- **API (`PATCH/GET /api/tenants/:id`):** same-origin (CSRF) + Zod + envelope; a
  contrast rejection surfaces as the DAL's `VALIDATION` message.
- **`/settings` page + `SettingsBranding` form (Admin):** color pickers with a
  LIVE preview (rendered through the real theme engine) and an inline WCAG-AA
  badge per color, logo URL, display name, and font select. Admin-only "Settings"
  added to the dashboard nav; the shell wordmark/logo now render the tenant's
  `displayName`/`logoUrl` (white-label) instead of a hardcoded "Back2You".
- **Tests (Vitest, +43 → 341 green):** the color math (hex, luminance, contrast,
  tonal monotonicity), the derivation + whitelist, the contrast gate (accept/
  reject/malformed), CSS injection-safety (drops non-whitelist keys + non-hex,
  no `<`/`}` breakout), the schema (strict, font allowlist, logo-URL safety), the
  DAL (RBAC denial, own-tenant pinning, contrast rejection, audit, cross-tenant
  NotFound), and the cache (read-through, hit-skips-DB, fail-open, invalidate).
  `typecheck`, `lint`, `build` pass. (Live-stack verification against Postgres +
  Redis still recommended before merge.)

## 2026-07-16 — Reports, auditing & CSV export (issue #16)

Tenant/role-scoped reporting over the now-complete inventory (#8) + claims (#11):
inventory health, claim throughput, streamed CSV export, and a read-only audit
trail (SPEC §10.6, §12; AGENT.md §7).

- **Aggregation lib (`src/lib/reports.ts`, isomorphic):** `computeInventoryReport`
  (counts by status/category/location, aging = AVAILABLE/PENDING older than 30d,
  returned-today) and `computeClaimsReport` (collected/rejected, rejection rate,
  avg time-to-return). PURE functions → the report math is unit-tested without a
  DB and the DAL just feeds them the tenant's rows.
- **Reports DAL (`src/server/dal/reports.ts`):** `inventoryReport` / `claimsReport`
  (`reports:view`, Staff+), `listAuditLog` (`audit:read`, Admin+, read-only), and
  `inventory/claimsExportRows` — all through the tenant-scoped context, so a
  report can never span tenants. Reads bounded per-tenant rows and aggregates
  in-process (moves to SQL `groupBy` at scale).
- **RBAC:** added the `audit:read` action (SUPER_ADMIN, ADMIN) to the central
  matrix + its independent conformance test; the write-side `writeAudit` (from
  #4, already capturing actor/tenant/IP/UA/diff) needed no change.
- **Scoped facade:** `auditLog` added to the tenant-scoped model list so audit
  reads are tenant-injected by construction.
- **API (SPEC §10.6):** `GET /api/reports/inventory`, `/claims` (Staff),
  `/audit` (Admin), and `/export?type=inventory|claims` — a **streamed** CSV
  (authorizes + scopes BEFORE the 200 stream; `csvField` from #8 neutralizes
  formula injection).
- **`/reports` page:** inventory stat tiles + category/location breakdown bars,
  claims throughput tiles, CSV export buttons, and — for Admins only — the
  read-only audit table (actor / action / entity / IP / time). "Reports" added
  to the dashboard nav.
- **Tests (Vitest, +10 → 298 green):** the report math (status/category/location
  buckets, aging, returned-today, rejection rate, avg-time-to-return, empty
  cases) and the DAL gating (`reports:view` denies Default; `audit:read` denies
  Staff; tenant isolation). `typecheck`, `lint`, `build` pass.
- **Live-verified** against Postgres: after seeding items + a collected and a
  rejected claim, the inventory report showed AVAILABLE=2/RETURNED=1 +
  returned-today=1, and the claims report 1 collected / 1 rejected / 50%
  rejection; both CSV exports streamed with correct headers/rows (bad `type` →
  400); the Admin audit trail listed all privileged actions
  (`auth.login.success`, `item.create`, every `claim.*`) with actor + diff; and
  `/reports` rendered 200 for an admin while 307→`/login` unauthenticated.

## 2026-07-16 — Claims lifecycle (issue #11)

The end-to-end claim flow (SPEC §5.2, §8.1–2, §10.4, §17.3): a Default user
claims a matched item and gets a reference + collection instructions; staff
verify → approve → mark collected via a server-enforced state machine that
couples the item status transactionally. Stacks on inventory (#8) and the
matching/search work (#9; the public entry point is #10's "Start a claim").

- **Claim state machine (`src/lib/claim-status.ts`, isomorphic):** the SPEC §5.1
  lifecycle `INITIATED→VERIFIED→APPROVED→COLLECTED`, with `REJECTED`/`EXPIRED`
  from any open state; terminal states are dead-ends. Enforced in the DAL,
  mirrored by the staff UI. `itemStatusForClaim` maps a claim status to the item
  status it implies (INITIATED→PENDING_CLAIM, COLLECTED→RETURNED,
  REJECTED/EXPIRED→AVAILABLE) so the coupling has ONE source of truth.
- **Claims DAL (`src/server/dal/claims.ts`):** PUBLIC `initiateClaim` (anonymous —
  like search it takes an explicit `tenantId`): resolves the masked item ref to
  an AVAILABLE item, upserts a **guest `DEFAULT` user** (contact-derived
  username, unusable password hash so it can never log in) to satisfy the
  claimant FK and carry broker-able contact, mints a unique collision-checked
  `CLM-XXXX-XXXX` reference, and — in ONE `$transaction` — reserves the item
  (AVAILABLE→PENDING_CLAIM, so two claims can't both reserve it) and creates the
  INITIATED claim. `getClaimByReference` returns the masked confirmation (never
  the finder's identity). STAFF `listClaims`/`getClaim`/`processClaim` go through
  the tenant-scoped, `claim:process`-gated context; `processClaim` enforces the
  machine as a **compare-and-swap** (only advances a claim still in the expected
  state, so concurrent staff actions can't race), couples the item status
  transactionally, and audits every decision.
- **API (SPEC §10.4):** `POST /api/claims` (public, tenant-resolved,
  rate-limited per tenant+IP, fails open), `GET /api/claims` (staff queue,
  `?status=`), `GET`/`PATCH /api/claims/:id` (staff detail / process, same-origin
  CSRF), and `GET /api/claims/reference/:code` (public masked confirmation).
- **Public pages (`app/(public)/claim/[ref]`):** ONE route serves both ends,
  keyed by prefix so #10's link (an item `M-…` ref) lands here — `M-…` →
  initiation form (name + contact → POST), `CLM-…` → confirmation with status,
  collection location + MapLibre pin + "Open in Maps", office hours, and what to
  bring. Finder contact is never shown; the platform brokers.
- **Staff Claim Center (`app/(app)/claims`):** the queue with an "Open" view and
  per-status filters, showing claimant contact (staff broker the return) and only
  the LEGAL next actions per claim; added "Claims" to the dashboard nav.
- **Tests (Vitest, +23 → 284 green):** the claim machine (happy path, reject/
  expire, illegal skips, terminal, item coupling), and the DAL — initiate
  (ref→item, reserve, guest claimant, atomic-race Conflict, validation),
  process (verify/collect/reject with item coupling, illegal→Conflict, RBAC
  denial), `listClaims` RBAC, and the masked confirmation (no finder PII). The
  fake Prisma gained a real `upsert`. `typecheck`, `lint`, `build` pass.
- **Live-verified** against Postgres + MinIO: search returned a masked item ref
  → `POST /api/claims` created `CLM-…` and reserved the item (→PENDING_CLAIM) →
  public confirmation exposed only masked fields (office hours, first-name
  greeting, no finder) → staff queue showed the broker contact → an illegal
  `collect`-from-`INITIATED` was 409 → verify→approve→collect drove the item to
  RETURNED → the per-IP limiter returned 429 past the cap → `/claim/[ref]` (both
  forms) rendered 200 while staff `/claims` 307→`/login`.

## 2026-07-16 — Public search & masked-match UI (issue #10)

The public/Default search experience (SPEC §6, §8.1, §17.2; BRAND §1/§5/§9;
AGENT.md §7). Text + image search over the #9 pipeline, rendering ONLY the
server-masked projection. Stacks on the Matching pipeline (#9).

- **Masking presentation (`src/lib/masking.ts`, isomorphic):** consumes a
  `MaskedMatch` (whose TYPE has no name/exact-location/photo) and only decides
  labels/colors — confidence chips (likely/possible), a category→icon map, a
  category-derived header accent, `formatFoundDate`, and an `isSafeMaskedMatch`
  guard that fails if any forbidden field (`name`/`id`/`photoUrl`/`room`/…) ever
  appears. The masking CONTRACT stays server-side in `@/lib/search` (#9); this
  layer cannot widen it.
- **MatchCard (`src/components/search/MatchCard.tsx`):** a glass bento card that
  is PHOTO-LESS by design — a Default user's match carries no image, so the
  header is a blurred category placeholder ("Photo hidden until verified"), the
  brand privacy promise (never render an unblurred found-item photo to non-staff;
  here we render none). Shows confidence, category, area, found-date, masked ref,
  and a "This is mine" CTA.
- **SearchExperience (`.../search/SearchExperience.tsx`):** text + image-dropzone
  glass cards wired to `POST /api/search/{text,image}` (tenant threaded via
  `?t=`), a `repeat(auto-fill,minmax(280px,1fr))` bento of masked matches, a
  confidence/category filter sidebar, and graceful loading / "no confident
  match" / degraded / error states. Client-side image validation mirrors the
  server policy. Pure fetchers keep the auto-run effect free of synchronous
  setState.
- **Claim intent (`.../search/ClaimIntentModal.tsx`):** "This is mine" opens a
  masked detail modal (no reveal) showing the same masked fields + the reference,
  and routes to `/claim/[ref]` to start a claim. The claim submission +
  confirmation is the Claims epic (#11) — the durable `ref → item` resolution the
  #9 review flagged lands there; this PR only initiates the intent.
- **Pages (`app/(public)/**`):** `/` search hub (glass-card hero over a soft
  gradient), `/search` shareable results route (`?q=` auto-runs), and a minimal
  honest `/report-lost` entry (dashed CTA target; proactive alerts arrive with
  Notifications #13 — no fake form). The old #1 scaffold proof page is replaced.
- **Tests (Vitest, +7 → 261 green):** masking presentation (confidence/icon/date)
  and the privacy guard (rejects any smuggled forbidden field; asserts the
  masked key-set is exactly `ref/confidence/similarity/category/area/foundAt`).
  The server-side "no PII leaves" proof is the #9 `dal/search.test.ts`.
  `typecheck`, `lint`, `build` pass.
- **Live-verified** against the running app + seeded tenant: `/`, `/search`,
  `/report-lost` render 200 while `/dashboard` still 307→`/login` (proxy gates
  only staff routes); the hub SSR shows the new search UI (scaffold gone); and
  the client data path (`/api/search/text`) returns masked matches with keys
  exactly `[area,category,confidence,foundAt,ref,similarity]` — no `name`/`id`
  leak (CSS-independent, so blur is reinforcement not the control).

## 2026-07-16 — Matching pipeline: Voyage embeddings + pgvector (issue #9)

The matching brain (SPEC §6, §10.3; AGENT.md §7–§8). Photos embed into pgvector
on attach; public image + hybrid-text search return threshold-gated, per-item
matches — masked server-side. Fills the #8 embedding seam. Stacks on inventory
(#8) and the pgvector data model (#3).

- **Voyage client (`src/server/services/voyage.ts`, server-only):** multimodal
  embeddings — `embedImage`/`embedText` with `input_type="document"` for indexing
  and `"query"` for search. Enforces the correctness rules HERE: the returned
  vector dimension MUST equal `VOYAGE_EMBED_DIM` (1024) or it throws
  (`VoyageDimensionError`) rather than poisoning the index; a timeout +
  bounded exponential backoff retries transient (429/5xx/network) failures and
  fails fast on 4xx. No key → `VoyageNotConfiguredError` so callers degrade
  gracefully. Key stays server-only.
- **Indexing pipeline (`src/server/dal/embeddings.ts`):** `embedAndStorePhoto`
  fetches the stored bytes, embeds as a `document`, and writes the vector via raw
  `${toSql(v)}::vector` SQL (the column is Prisma-`Unsupported`) + `embeddingModel`
  + `embeddedAt`, pinned to the photo's tenant. Best-effort by contract — a
  failure returns a result (never throws) and leaves `embeddedAt = null` for the
  `backfillPendingEmbeddings` retry job (which also re-embeds on a model/dim
  change; never mixes dims). The #8 seam (`embedding-queue.ts`) now embeds INLINE
  for the MVP by delegating here — call site unchanged.
- **Search DAL (`src/server/dal/search.ts`):** PUBLIC, tenant-scoped (explicit
  `tenantId` — search is anonymous). Image → cosine KNN (`<=>`) aggregated per
  item (`MIN` distance) over `AVAILABLE`, embedding-bearing photos (SPEC §5.4).
  Text → HYBRID max-fusion of the same semantic KNN and a Postgres full-text
  search (`to_tsvector`/`plainto_tsquery`/`ts_rank`, no extension) over
  name/description/category — so text search still works during a Voyage outage.
  Distance→similarity, tenant-tunable threshold → "no confident match" below it.
- **Masking (`src/lib/search.ts`, isomorphic):** the server-computed MASKED
  projection (SPEC §6 privacy rule, AGENT.md §7): a match carries ONLY a
  non-reversible `ref`, confidence bucket (likely/possible), rounded similarity,
  category, approximate area, and found-date — never the item name, exact
  location, or a photo. Confidence bucketing + tenant knobs (min/likely
  similarity, max results) resolved from `Tenant.settings`, clamped.
- **API (SPEC §10.3):** `POST /api/search/text` (JSON `{q}`) and `POST
  /api/search/image` (raw image body: allow-list + size cap + magic-byte check;
  query image is never stored, AGENT.md §7). Both resolve the tenant from the
  request (host / `?t`), are rate-limited per tenant+IP (Redis sliding window,
  fails OPEN), and return the masked envelope with a `degraded` flag.
- **Attach-latency guard (review):** the inline embed on `POST
  /api/items/:id/photos` is TIME-BOXED — the seam passes `maxAttempts: 1` +
  an 8 s timeout, so a slow/down Voyage delays attach by at most ~8 s instead of
  the full `3 × 15 s` retry budget; the photo keeps `embeddedAt = null` and is
  re-embedded with the generous default retries by `backfillPendingEmbeddings`.
- **Tests (Vitest, +28 → 254 green):** Voyage dim-enforcement / retry-backoff /
  fail-fast / not-configured; masking + threshold gating + tunable config;
  embedding best-effort (skip/not-found/failed-never-throws/store) + bounded
  inline options forwarded to the embedder; search threshold gating, per-item
  KNN, hybrid fusion ordering, graceful degradation, and the privacy invariant
  (no name/id leak). `typecheck`, `lint`, `build` pass.
- **Live-verified** against pgvector Postgres + MinIO: the exact `::vector` store
  + cosine KNN (`<=>`, `MIN`, `AVAILABLE`/tenant filters) ranked the near item at
  distance 0.005 and gated the far item at 0.90; the `AVAILABLE` filter excluded
  an archived item; FTS matched correctly. Through the running app: text search
  returned masked matches (no name/id leak) with FTS working WITHOUT a Voyage key
  (`degraded: true`), image search degraded to an empty 200, input validation
  (415/413/400) + unknown-tenant 404 held, and the per-IP limiter returned 429
  past the threshold.

## 2026-07-16 — Inventory & item photos, staff dashboard (issue #8)

The staff inventory experience — log/edit/close found items with multi-photo,
category, location, date and notes; the dashboard, filterable table, and
server-enforced status machine (SPEC §8.2, §10.2, §17.1). Stacks on the
DAL/RBAC spine (#4), storage/uploads (#6), and locations (#7).

- **Items DAL (`apps/web/src/server/dal/items.ts`):** extends the #4
  representative module with offset pagination (`listItemsPage` + `countItems`),
  a shared `buildWhere` filter (status/category/location/`q`/found-date range),
  `getInventoryStats` (dashboard counters, tenant-scoped), `archiveItem`
  (Admin-only via `item:delete` — a soft transition to `ARCHIVED`, never a hard
  delete), and a status-machine guard on `updateItem`. `createItem`/`updateItem`
  now fold free-text `notes` into the `metadata` bag (Item has no notes column)
  and re-validate through the shared Zod schemas at the DAL boundary.
- **Status state machine (`src/lib/item-status.ts`, isomorphic):** the SPEC §5.1
  lifecycle (`AVAILABLE ⇄ PENDING_CLAIM → RETURNED|DISPOSED|ARCHIVED`, archived
  terminal) as the single source of truth the DAL ENFORCES (illegal →
  `ConflictError`/409) and the UI mirrors (offers only legal transitions). A
  same-status PATCH is idempotent.
- **Item-photos DAL (`.../dal/item-photos.ts`):** the second half of the presign
  upload (#6). `attachItemPhoto` authorizes `photo:upload`, confirms the storage
  key is under the caller's `tenants/{tenantId}/` prefix, re-verifies the stored
  object's REAL type by magic bytes (a presigned PUT only validates the declared
  type), then creates the row inside a `$transaction` that maintains the
  single-primary invariant (`Item.primaryPhotoId` + `ItemPhoto.isPrimary`), and
  triggers the embedding SEAM. `removeItemPhoto` re-promotes a primary on delete;
  `setPrimaryItemPhoto` repoints atomically; `listItemPhotos` returns
  presigned-GET views (never raw keys).
- **Embedding seam (`.../services/embedding-queue.ts`):** `enqueueEmbedding` is a
  deliberate NO-OP for #8 (photo lands with `embeddedAt = null`, so search
  ignores it) with a fixed signature + best-effort contract — a queue failure
  never aborts attach. Issue #9 (matching) fills ONLY this function body.
- **API (SPEC §10.2):** `GET/POST /api/items`, `GET/PATCH/DELETE /api/items/:id`,
  `GET/POST /api/items/:id/photos`, `PATCH/DELETE
  /api/items/:id/photos/:photoId`, and a streaming `GET /api/items/export` (CSV,
  cursor-batched — the whole table is never buffered). Every handler validates
  with the shared `.strict()` schemas, enforces same-origin on mutations (CSRF),
  and maps DAL errors onto the `{ data, error, meta }` envelope.
- **Dashboard shell + pages (`app/(app)/**`):** a server `(app)/layout.tsx`
  resolves the session and gates the dashboard (DEFAULT → public hub); the
  BRAND §5 side+top nav shell (`components/app-shell/AppShell.tsx`) with mobile
  drawer + origin-verified logout. `/dashboard` (stat tiles + recent activity),
  `/inventory` (debounced filter/search + status pills + CSV export +
  pagination), `/inventory/new` (Log Found Item form: photos via presign→PUT→
  attach, category, location, date, notes), `/inventory/[id]` (multi-photo
  gallery with set-primary/remove/add, per-photo embedding status, the legal-only
  status control, inline edit, Admin archive). Shared `photo-upload.ts` client
  helper + `StatusPill`/`StatTile` components.
- **CSV export hardening (review):** `csvField` (extracted to `src/lib/csv.ts`)
  now neutralizes **formula injection** (CWE-1236) — a free-text value starting
  with `= + - @`/tab/CR is prefixed with `'` before RFC-4180 quoting, so a
  `=HYPERLINK(...)`/DDE payload in an item name can't execute when another user
  opens the export. The export's cursor loop was also made stable: `listItems`
  now orders by a **total** key (`[{ foundAt: desc }, { id: desc }]`) so the
  `id`-cursor can't skip/duplicate rows tied on `foundAt` across a batch.
- **Tests (Vitest, +44 → 226 green):** the status machine (legal/illegal/
  idempotent transitions), Admin-only archive + Staff denial + cross-tenant
  NotFound, tenant-scoped stats, photo attach (tenant-key guard, magic-byte
  reject, best-effort embedding, single-primary invariant, cross-tenant), remove/
  set-primary, the isomorphic item/photo schemas (`.strict()`, future-date,
  notes folding), and CSV escaping (RFC-4180 + formula-injection). `typecheck`,
  `lint`, `build` all pass.
- **Live-verified** against ephemeral Postgres + MinIO: login as tenant Admin →
  create item → presign → PUT → attach (primary, `embeddedAt = null`) → a spoofed
  non-image claiming `image/png` is REJECTED by magic-byte re-verification →
  detail with primary pointer → status machine (legal PATCH + illegal → 409) →
  filtered list/pagination → all four pages render 200 → Admin archive →
  ARCHIVED → CSRF foreign-origin POST → 403.

## 2026-07-16 — Authentication, sessions & seeding (issue #5)

Username/password auth with argon2id, opaque server-side sessions, login
rate-limiting, CSRF, and an idempotent seeded admin. Builds on the Sprint 1
DAL/RBAC/session-resolver foundation — implements the session ISSUANCE side and
wires it to the existing `context.ts` resolver (same SHA-256 token hashing, so
issued tokens round-trip through resolution).

- **Password (`apps/web/src/server/auth/password.ts`):** argon2id via
  `@node-rs/argon2` (memory 19 MiB, iterations 3, parallelism 1 — meets/exceeds
  the SPEC §9 floor). Constant-time verify that fails closed on malformed
  hashes; a lazily-computed decoy-hash verifier (`verifyDummyPassword`) gives the
  "unknown user" branch the same CPU cost as a real verify (anti-enumeration).
- **Sessions (`.../auth/session.ts`):** opaque 32-byte token, only its SHA-256
  hash stored as `Session.id` (reuses `context.ts#hashSessionToken`). Sliding
  (7d idle) + absolute (30d) expiry encoded into the single `expiresAt` column so
  the existing resolver enforces both; `refreshSession` slides on activity capped
  by the absolute deadline. `rotateSession` on privilege change, `destroySession`
  on logout. `HttpOnly + Secure(prod) + SameSite=Lax` cookie helpers.
- **Credential auth + flow (`.../auth/login.ts`, `.../auth/me.ts`):**
  `authenticate()` resolves a username within a tenant scope (or `tenantId=null`
  for the global SuperAdmin) and verifies argon2 — unknown user, inactive user,
  and wrong password ALL return `null` and spend one verification (no
  enumeration). `performLogin()` orchestrates rate-limit → verify → issue session
  → audit → self-profile, shared verbatim by the API route and the login action.
  `getSessionProfile()` never selects `passwordHash`.
- **Routes (`app/api/auth/**`):** `POST /login` (JSON + Zod `.strict()` + CSRF +
  rate-limit; sets the session cookie; generic 401 on failure), `POST /logout`
  (destroys the session ROW then clears the cookie; CSRF-guarded; idempotent),
  `GET /me` (server-session profile + sliding refresh).
- **Rate limiting (`.../server/rate-limit/`):** Redis sliding-window (log-based
  sorted sets) as a pure algorithm over a 4-op interface (unit-tested with an
  in-memory fake) + an `ioredis` adapter. Login policy = per-IP attempt throttle
  (30/15min) + per-username failure lockout (5/15min, case-folded, cleared on
  success, auto-lifting). Fails OPEN on a Redis outage so a cache blip can't
  become a total auth outage.
- **CSRF (`.../auth/csrf.ts`):** strict same-origin verification via
  `Origin`/`Sec-Fetch-Site` (fail closed on foreign or attested cross-site), plus
  a constant-time double-submit token pair — reusable by later mutation routes.
- **Seed (`prisma/seed.ts`):** idempotent upsert of a `demo` Tenant + a global
  SuperAdmin + a tenant Admin, argon2id-hashed from env (`SEED_TENANT_SLUG`,
  `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`). FAILS FAST if
  `SEED_ADMIN_PASSWORD` is unset; never hard-codes a credential.
- **Pages (`app/(auth)/**`):** `/login` BRAND glass-card surface (client form over
  a shared server action; rate-limit surfaced as a friendly message) and
  `/logout` (server action that destroys the session + clears the cookie).
- **Tests (Vitest, 140 green; +42 over the #4 baseline):** password hash/verify,
  session create/refresh(sliding+absolute)/rotate/destroy, CSRF origin +
  double-submit, sliding-window + login lockout logic, and — critically — proof
  that unknown-user and wrong-password authentication are indistinguishable.
- **Live-verified** against ephemeral Postgres + Redis: seed idempotency +
  fail-closed, login happy path, generic-error enumeration parity, CSRF 403,
  per-username lockout (5 → 429), logout row-destruction (old token → 401).

## 2026-07-16 — Locations & maps (issue #7)

Location management with map pins (MapLibre GL) behind a provider abstraction.
Stacked on the DAL/RBAC spine (issue #4).

- **Locations DAL (`apps/web/src/server/dal/locations.ts`):** tenant-scoped
  `list/get/create/update/delete`, each following the mandatory pattern
  (`requireContext` → `requireCan('location:manage')` → `scoped().location` →
  `writeAudit`). Staff+. Cross-tenant ids resolve to `NotFoundError` (no IDOR
  oracle). Mutations are audited.
- **Shared Zod schemas (`.../lib/schemas/location.ts`):** isomorphic (DAL +
  routes + client form). `name` required; optional `description/building/room`;
  WGS-84 coordinates (`latitude −90..90`, `longitude −180..180`), both-or-neither,
  `.strict()`. Enforced at the DAL boundary too (defense in depth).
- **API (SPEC §10.6):** `GET/POST /api/locations`, `PATCH/DELETE
  /api/locations/:id` — Staff, tenant-scoped, standard `{ data, error, meta }`
  envelope. Handlers validate input, enforce same-origin on mutations (CSRF,
  AGENT §5), and never leak internals.
- **`/locations` page (`app/(app)/locations`):** list + create/edit/delete +
  MapLibre map. `MapView.tsx` is a reusable, client-only map (loaded via
  `next/dynamic({ ssr: false })`) with pin-drop lat/lng capture, selectable
  markers, a floating glass info panel + "Open in Maps" (BRAND §5), and
  `prefers-reduced-motion` support.
- **Provider abstraction (`.../lib/maps/style.ts`):** MapTiler / Protomaps
  selected via `NEXT_PUBLIC_MAP_TILE_PROVIDER` + publishable
  `NEXT_PUBLIC_MAP_TILE_KEY` (browser tile key — not a server secret). No key →
  a self-contained neutral fallback style so dev/build work without an account.
- **CSP (`next.config.ts`):** allow-listed `api.maptiler.com` +
  `api.protomaps.com` in `connect-src`/`img-src`, and `worker-src blob:` for
  MapLibre's parser worker.
- **Tests (Vitest):** `locations.test.ts` proves cross-tenant read/update/delete
  are denied, RBAC denies non-Staff, and Zod rejects out-of-range lat/lng.
  Full suite: 112 unit tests pass. `typecheck`, `lint`, `build` all pass (build
  needs a `DATABASE_URL`, dummy is fine — the Prisma singleton imports without
  connecting, per the existing test/CI convention).

## 2026-07-16 — Object storage & secure uploads (issue #6)

S3-compatible presigned uploads with hard server-side validation so photos land
safely before embedding (SPEC §10.2, §14; AGENT.md §4, §12). Stacked on the
DAL/RBAC spine (issue #4).

- **Storage service (`apps/web/src/server/services/storage.ts`, server-only):**
  `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` v3. Lazily-built S3
  client from the validated `env` module (path-style addressing for MinIO;
  credentials never leave the server). Presigned **PUT** (`Content-Type` bound
  into the signature, 120 s expiry) and presigned **GET** (300 s) helpers —
  images are served straight from storage, never proxied through the app
  (AGENT.md §12). `buildItemPhotoKey()` mints a **random**, tenant-partitioned
  key `tenants/{tenantId}/items/{uuid}.{ext}`; a user filename is never accepted
  or embedded. `getObjectHeaderBytes()` does a ranged GET for cheap verification.
- **File validation (`.../services/file-validation.ts`, server-only):**
  magic-byte detection for jpeg (`FF D8 FF`), png (`89 50 4E 47…`) and webp
  (`RIFF…WEBP`); rejects spoofed payloads incl. non-WebP RIFF containers.
  `verifyStoredImage(key, expectedType?)` fetches the header and confirms the
  REAL type (and optionally that it matches the declared type) — the helper the
  items/photos epic calls post-upload before an object is usable/embeddable.
- **Uploads DAL (`.../dal/uploads.ts`, server-only):** `presignItemPhotoUpload`
  authorizes through `requireContext` + `requireCan('photo:upload')` (Staff+);
  tenant is derived from the session, never the client; defensive
  `TenantScopeError` guards against ever minting an unscoped key.
- **Route `POST /api/uploads/presign` (`app/api/uploads/presign/route.ts`):**
  same-origin CSRF guard → Zod `.strict()` body (allow-listed
  `image/jpeg|png|webp`, size ≤ 10 MB, **no** filename/key field) → DAL presign →
  `{ url, key, headers, expiresIn }` in the `{ data, error, meta }` envelope.
- **Shared (`src/lib/uploads.ts` isomorphic, `src/lib/http.ts`):** one source of
  truth for the allowed types / 10 MB cap / request schema, and the reusable
  same-origin helper. `next.config` `images.remotePatterns` stays empty (SSRF).
- **Tests (Vitest, +28 → 126 green):** schema rejects disallowed content-type,
  oversized/invalid size and unknown fields; keys are random & filename-free;
  magic bytes accept the 3 formats and reject others; DEFAULT is denied via the
  DAL, tenant-less SuperAdmin fails closed; CSRF guard accepts same-origin /
  rejects cross-site. **Verified against live MinIO:** presign → PUT a real
  JPEG/PNG/WebP → magic-byte verify PASS; a non-image claiming `image/png` is
  REJECTED.

## 2026-07-15 — Data Access Layer, RBAC & tenant isolation (issue #4)

The security spine: authorization lives in the DAL (never only in `proxy.ts`),
and every DB touch resolves session → checks RBAC → injects `tenantId`. Stacked
on issue #3.

- **Auth context (`apps/web/src/server/auth/context.ts`):** `getCurrentUser()`
  (server-only) resolves the session — hashes the opaque cookie token (SHA-256),
  looks up `Session`, verifies expiry + active user, and projects
  `{ userId, role, tenantId }`. Fails closed (`null`) with no valid session.
  Session *issuance* is issue #5; the pure `resolveCurrentUser(deps)` + a test
  seam (`__setTestCurrentUser`) allow fake user contexts without a cookie/DB.
- **RBAC policy (`.../auth/rbac.ts`):** central `can(user, action, resource?)`
  implementing the SPEC §2 matrix for all four roles as a typed `Action` union
  (tenant CRUD, user manage, branding, item CRUD, photo upload, locations,
  claims, tracker issue/register, search, reports). Defense-in-depth
  tenant-boundary check for non-SuperAdmin. No ad-hoc role checks elsewhere.
- **Tenant scoping (`.../dal/scoped.ts`):** `scoped(prisma, ctx)` returns a
  Prisma facade that injects `tenantId` into every read/write **by construction**
  (spread-last so client input can't override it); a missing filter is
  impossible to express. Throws `TenantScopeError` for null-tenant (SuperAdmin)
  callers, forcing them onto explicit admin functions.
- **DAL (`.../dal/`):** `context.ts` (`requireContext` fail-closed +
  `requireCan`), `items.ts` (representative resource module: context → can →
  scoped → audit), `admin.ts` (explicit SuperAdmin cross-tenant fns, never via
  `scoped()`), `audit.ts` (minimal mutation audit-writer seam), `errors.ts`
  (DAL error taxonomy). All server-only.
- **Envelope (`.../lib/response.ts`):** `{ data, error, meta }` with stable safe
  codes; unknown throwables and `TENANT_SCOPE` collapse to a generic 500 (no
  internal leakage).
- **Tenant resolution (`.../lib/tenant.ts`):** server-side, by host (custom
  domain / subdomain) or `?t=slug`; disabled tenants never resolve.
- **Tests (Vitest, 98 green):** `pnpm test` now runs `vitest run`. Prove
  cross-tenant read + write are denied via the scoped DAL, `can()` matches the
  SPEC §2 matrix (table-driven), a session-less mutation is rejected
  (fail-closed), and SuperAdmin cross-tenant works only through the explicit
  admin function. Prisma is mocked (fake client + injected context) — no DB.

---

## 2026-07-15 — Data model, Prisma 7 schema & pgvector migration (issue #3)

The data spine every later epic builds on. Stacked on issue #1.

- **Prisma 7 schema (`apps/web/prisma/schema.prisma`):** all SPEC §5.1 enums
  (`Role ItemStatus ClaimStatus TrackerStatus SearchChannel SearchType
  NotifChannel`) and all §5.2 models (`Tenant User Session MessengerIdentity
  Location Item ItemPhoto Tracker TrackerBatch Claim SearchLog Notification
  AuditLog`) with typed fields, named relations, and soft-delete (`Tenant.disabledAt`).
  Constraints/indexes: `@@unique([tenantId, username])`, tracker
  `@@unique([tenantId, code])`, `Claim.referenceCode @unique`, MessengerIdentity
  `@@unique([channel, externalId])`, `Item.primaryPhotoId @unique`, and
  tenant-scoped indexes on `status`, `category`, `foundAt` (plus standalone ones).
- **pgvector:** `ItemPhoto.embedding` modelled as `Unsupported("vector(1024)")?`
  with `embeddingModel` + `embeddedAt`. The type, extension, and HNSW index are
  handled by hand-written migrations (Prisma can't manage them).
- **Migrations (`apps/web/prisma/migrations/`):** extension-first ordering —
  `enable_pgvector` (`CREATE EXTENSION`) → Prisma baseline `init_core_schema`
  (all tables + the `vector(1024)` column) → `item_photo_embedding_hnsw`
  (HNSW `vector_cosine_ops`, `m=16, ef_construction=64`). See `docs/migrations.md`.
- **Prisma 7 wiring:** `apps/web/prisma.config.ts` (ESM, Rust-free, `defineConfig`,
  env-driven datasource, `tsx` seed). Rust-free client generated by the
  `prisma-client` generator into `src/generated/prisma` (git-ignored, regenerated
  on install via `postinstall`). Server-only client singleton at
  `src/server/db/index.ts` connects through the `@prisma/adapter-pg` driver adapter.
- **KNN verified:** the SPEC §5.4 `$queryRaw` match query runs against seeded
  rows and returns correctly ordered cosine distances.
- **Scripts:** real Prisma `db:migrate` / `db:deploy` / `db:generate` / `db:seed`
  / `db:studio` (replacing the #1 placeholders); minimal idempotent-safe
  `prisma/seed.ts` stub (no hard-coded credentials; fleshed out in issue #5).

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
