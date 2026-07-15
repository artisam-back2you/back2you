# SPEC.md — Back2You: Lost & Found Management Platform

**Version:** 1.0 (MVP scope) · **Audience:** the coding agent implementing this system.
**Companion docs:** `BRAND.md` (design system), `AGENT.md` (engineering + security playbook).

---

## 1. Product Summary

Back2You is a **multi-tenant, white-label** platform for managing lost-and-found items, primarily for
schools but deployable to any institution (offices, transit hubs, campuses, events).

Core loop:
1. **Staff** log found items into inventory with photos + metadata + a location (map-pinnable).
2. **Users** (students/employees/public) search inventory by **text** or by **image**. Matching is
   powered by **Voyage multimodal embeddings** + **pgvector** similarity search.
3. Users are told *whether a likely match exists* — they do **not** see the full item — and must come
   in person to claim/collect it (identity verified by staff).
4. **Trackers** (physical QR stickers) can be registered by users to pre-tag ownership; when a tagged
   item is later found & logged, the owner is **notified automatically**.
5. A **Messenger/WhatsApp bot** lets users search without installing anything.

Reporting a found item and registering a tracker are **mobile-first** (Capacitor app: camera,
multi-photo, QR scan, push).

---

## 2. Roles & Permissions

| Role | Scope | Capabilities |
|---|---|---|
| **SuperAdmin** | Global (us / developers) | Manage tenants, global settings, provisioning, cross-tenant support, feature flags. Not scoped to one tenant. |
| **Admin** | One tenant | Everything Staff can do **+** manage users (invite/create/deactivate, assign roles), edit tenant branding/settings, issue tracker batches, view all reports. |
| **Staff** | One tenant | Log/edit/close found items, manage photos, manage locations, verify & process claims, view reports. **Cannot** manage users or edit branding. |
| **Default** | One tenant (or public) | Search (text/image), view match indications, initiate claims, register trackers, manage own trackers, receive notifications. Students/employees. |

**Authorization model:** Role-Based Access Control enforced **server-side at the data-access layer**
(see AGENT.md). Every query is additionally scoped by `tenantId` (tenant isolation). A user's role +
tenant come from the server session, never from the client.

Permission matrix (representative — enforce in a central policy module):

| Action | SuperAdmin | Admin | Staff | Default |
|---|---|---|---|---|
| CRUD tenants | ✅ | ❌ | ❌ | ❌ |
| Manage users / roles | ✅ (any) | ✅ (own tenant) | ❌ | ❌ |
| Edit branding/settings | ✅ | ✅ | ❌ | ❌ |
| Create/edit inventory items | ✅ | ✅ | ✅ | ❌ |
| Upload item photos | ✅ | ✅ | ✅ | ❌ |
| Manage locations | ✅ | ✅ | ✅ | ❌ |
| Process/verify claims | ✅ | ✅ | ✅ | ❌ |
| Issue tracker batches | ✅ | ✅ | ❌ | ❌ |
| Register a tracker (ownership) | ✅ | ✅ | ✅ | ✅ |
| Search inventory | ✅ | ✅ | ✅ | ✅ |
| Initiate a claim | ✅ | ✅ | ✅ | ✅ |
| View reports/audit | ✅ | ✅ | ✅ (limited) | ❌ |

---

## 3. Tech Stack (pinned to latest stable as of July 2026)

> Rationale: the request requires latest versions and best practices. Pin majors; allow patch/minor
> ranges. Confirm exact patch at install time (`pnpm outdated`).

**Web (frontend + backend, one Next.js app):**
- **Next.js `^16.2`** (App Router, Server Components, Server Actions, Route Handlers, Turbopack default). Current stable line 16.2.x (16.2.10). Middleware file is `proxy.ts` in 16.x.
- **React `^19.2`**, **React DOM `^19.2`**.
- **TypeScript `^5.9`** (strict).
- **Node.js `>=22` LTS** (Next 16 requires ≥20.9; use 22 LTS).
- **Tailwind CSS `^4.3`** (CSS-first `@theme`, `@tailwindcss/postcss`). No `tailwind.config.js`.
- **Prisma ORM `^7`** + **`@prisma/client@^7`** (Rust-free TS engine, ESM, `prisma.config.ts`).
- **PostgreSQL 17** + **pgvector** extension (vector similarity). `pgvector` npm helper for encoding.
- **Auth:** custom username/password sessions (argon2id + server-side session store) — see §9. `next-auth@^5` (Auth.js) is an acceptable alternative if the team prefers it; either way, authorization is enforced at the DAL, not solely in `proxy.ts`.
- **Validation:** **Zod `^4`** (all input boundaries) + `@t3-oss/env-nextjs` for typed env.
- **Object storage client:** `@aws-sdk/client-s3@^3` + `@aws-sdk/s3-request-presigner@^3` (S3-compatible; MinIO in dev, Railway-hosted MinIO/volume-backed store in prod).
- **Cache/queue/rate-limit:** Redis via `ioredis@^5`; `@upstash/ratelimit` (works with any Redis) or a custom sliding-window limiter.
- **Embeddings:** **Voyage AI** `voyage-multimodal-3.5` via REST (`https://api.voyageai.com`) or the official Voyage TypeScript SDK. 1024-dim output (Matryoshka; 256/512/1024/2048 available). `input_type: "document"` for indexing, `"query"` for search.
- **Maps:** **MapLibre GL JS `^5`** with a configurable tile provider (MapTiler / Protomaps). Google Maps JS API is an allowed alternative behind the same abstraction.
- **QR:** `qrcode@^1` (generation, server-side). Scanning is mobile-only via Capacitor MLKit.
- **Logging:** `pino`. **Errors:** Sentry (optional). **Jobs:** BullMQ (optional, Redis-backed) for notifications & embedding backfill.
- **Package manager:** **pnpm `^10`**.

**Mobile (MVP):**
- **Capacitor `^8.4`** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android`).
- Plugins: `@capacitor/camera`, `@capacitor-mlkit/barcode-scanning` (QR), `@capacitor/push-notifications` (FCM/APNs), `@capacitor/geolocation`, `@capacitor/preferences`, `@capacitor/filesystem`.
- MVP approach: the Capacitor shell loads the same Next.js web app (a dedicated `/m` route group / responsive PWA), invoking native camera/scanner/push through a thin JS bridge. No separate UI framework required.

**Hosting:** **Railway** for all services — Next.js app, PostgreSQL (with pgvector), Redis, object storage (MinIO service or volume-backed), and (optional) a worker service.

---

## 4. High-Level Architecture

```
                    ┌──────────────────────────────────────────────┐
   Web browser ────▶│  Next.js 16 (App Router)                      │
   Capacitor app ──▶│   • React Server Components + Server Actions   │
   Messenger/WA ───▶│   • Route Handlers (/api/*, webhooks)         │
                    │   • Data Access Layer (DAL) — authz + tenant  │
                    └───────┬───────────────┬───────────┬──────────┘
                            │               │           │
                    ┌───────▼──────┐ ┌──────▼─────┐ ┌───▼────────┐
                    │ PostgreSQL17 │ │   Redis    │ │ S3-compat   │
                    │  + pgvector  │ │ cache/queue│ │ object store│
                    └──────────────┘ └────────────┘ └────────────┘
                            ▲
                            │ embeddings (HTTPS)
                    ┌───────┴────────┐   ┌───────────────┐   ┌──────────────┐
                    │  Voyage AI     │   │ Meta Graph API │   │  Map tiles    │
                    │ multimodal-3.5 │   │ Messenger + WA │   │ MapLibre/prov │
                    └────────────────┘   └───────────────┘   └──────────────┘
```

**Request-time authz path (critical):** every mutation/query flows through a DAL function that (a)
resolves the session, (b) checks role permission, (c) injects `tenantId` into the query. `proxy.ts`
only does coarse redirects (unauthenticated → `/login`); it is **not** the security boundary
(App Router middleware/proxy has had repeated bypass CVEs — see AGENT.md §Security).

---

## 5. Data Model (Prisma schema)

PostgreSQL 17 + pgvector. Vector columns use `Unsupported("vector(1024)")` in Prisma with a custom
migration that runs `CREATE EXTENSION vector` and builds an **HNSW** index
(`vector_cosine_ops`). Similarity queries use `$queryRaw`/TypedSQL.

### 5.1 Enums
```prisma
enum Role            { SUPER_ADMIN ADMIN STAFF DEFAULT }
enum ItemStatus      { AVAILABLE PENDING_CLAIM RETURNED DISPOSED ARCHIVED }
enum ClaimStatus     { INITIATED VERIFIED APPROVED REJECTED COLLECTED EXPIRED }
enum TrackerStatus   { UNREGISTERED ACTIVE REPORTED_LOST RECOVERED DISABLED }
enum SearchChannel   { WEB MOBILE MESSENGER WHATSAPP }
enum SearchType      { TEXT IMAGE }
enum NotifChannel    { IN_APP PUSH EMAIL MESSENGER WHATSAPP }
```

### 5.2 Core models (abridged; agent fills types/indexes/relations)

**Tenant** — white-label unit.
`id, slug (unique), displayName, brandColors Json, logoUrl?, fontFamily?, settings Json, host?, createdAt, updatedAt`. Relations to all tenant-scoped models. Soft-delete via `disabledAt?`.

**User**
`id, tenantId?, username, passwordHash, role Role, name, email?, phone?, isActive, lastLoginAt?, createdAt, updatedAt`.
Constraints: `@@unique([tenantId, username])`. SuperAdmin has `tenantId = null`. `passwordHash` = argon2id. Never selected into client payloads.

**Session** (server-side sessions; see §9)
`id (opaque token hash), userId, expiresAt, ip?, userAgent?, createdAt`.

**MessengerIdentity** — links chat platform users to a Back2You user (or anonymous).
`id, tenantId, channel SearchChannel, externalId (PSID / WA phone hash), userId?, verified, createdAt`. `@@unique([channel, externalId])`.

**Location**
`id, tenantId, name, description?, building?, room?, latitude Float?, longitude Float?, createdAt`. Used for map pins.

**Item** (inventory record for a found item)
`id, tenantId, name, description?, category, status ItemStatus, locationId?, foundAt, loggedById (User/staff), metadata Json, primaryPhotoId?, createdAt, updatedAt`.
Indexes on `tenantId, status, category, foundAt`.

**ItemPhoto**
`id, itemId, tenantId, storageKey, contentType, width?, height?, blurhash?, isPrimary, embedding Unsupported("vector(1024)")?, embeddingModel?, embeddedAt?, createdAt`.
Multiple photos per item improve match recall. HNSW index on `embedding`.

**Tracker** (physical QR sticker)
`id, tenantId, code (unique, printed on sticker), status TrackerStatus, ownerId? (User), itemLabel?, batchId?, registeredAt?, reportedLostAt?, linkedItemId?, createdAt`.
`@@unique([tenantId, code])` (or globally unique code space — see §7).

**TrackerBatch** — admin-issued sticker batches.
`id, tenantId, quantity, note?, createdById, createdAt`.

**Claim**
`id, tenantId, itemId, claimantId (User), referenceCode (unique), status ClaimStatus, verificationNotes?, processedById?, createdAt, verifiedAt?, collectedAt?, expiresAt`.
A claim references a found item and drives the in-person pickup flow.

**SearchLog** (audit + analytics; no raw images retained beyond retention window)
`id, tenantId, userId?, channel SearchChannel, type SearchType, queryText?, queryImageKey?, topResults Json, createdAt`.

**Notification**
`id, tenantId, userId, type, channel NotifChannel, payload Json, sentAt?, readAt?, createdAt`.

**AuditLog** (security-sensitive actions)
`id, tenantId?, actorUserId?, action, entityType, entityId?, diff Json?, ip?, userAgent?, createdAt`.

### 5.3 pgvector migration (custom SQL, illustrative)
```sql
CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE "ItemPhoto" ADD COLUMN "embedding" vector(1024);
CREATE INDEX item_photo_embedding_hnsw
  ON "ItemPhoto" USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

### 5.4 Match query (illustrative)
Given a query embedding `$1::vector`, return best item matches for a tenant, aggregating over photos:
```sql
SELECT i.id, i.name, i.status, MIN(p.embedding <=> $1::vector) AS distance
FROM "ItemPhoto" p
JOIN "Item" i ON i.id = p."itemId"
WHERE i."tenantId" = $2 AND i.status = 'AVAILABLE' AND p.embedding IS NOT NULL
GROUP BY i.id
ORDER BY distance ASC
LIMIT 12;
```
Convert distance → confidence (`similarity = 1 - distance` for cosine). Apply a tenant-tunable
threshold; below threshold → "no confident match." Optionally re-rank top-K with Voyage reranker.

---

## 6. Matching Pipeline (Voyage + pgvector)

**Indexing (on photo upload):**
1. Staff uploads photo(s) → stored to object storage (presigned PUT).
2. Server enqueues an embedding job (or does it inline for MVP).
3. Fetch bytes → call Voyage `multimodal-embed` with `model=voyage-multimodal-3.5`, `input_type="document"`, `output_dimension=1024`.
4. Store the returned vector in `ItemPhoto.embedding` (+ `embeddingModel`, `embeddedAt`).

**Searching:**
- **Image search:** user uploads a photo → embed with `input_type="query"` → pgvector KNN over
  `AVAILABLE` items in the tenant → aggregate per item → threshold → return **match indication only**
  (category, found-time, location area, blurred/absent image). Never return full unblurred images or
  precise identifying details to a Default user.
- **Text search:** embed the text query with the same multimodal model (`input_type="query"`) for
  semantic match, **and** run a Postgres full-text/`pg_trgm` search over `name/description/category`;
  merge + rank. This hybrid handles both "blue north face backpack" and visual similarity.

**Privacy rule (enforced server-side):** search responses to Default users contain only:
match confidence bucket (e.g., "likely / possible"), category, approximate location, date found, and
a masked reference. Photos, if shown at all, are blurred thumbnails. Exact match confirmation happens
in person during the claim.

**Tuning knobs (per tenant settings):** similarity threshold, max results, whether blurred thumbnails
are shown, reranking on/off, embedding dimension.

---

## 7. Trackers (QR ownership pre-tagging)

- **Codes:** Admin issues a `TrackerBatch`; the system generates N unique `Tracker` rows with codes
  (e.g., `B2Y-XXXX-XX`, cryptographically random, collision-checked). QR encodes a URL:
  `https://{host}/t/{code}`. Codes are globally unique to allow cross-tenant scanning routing.
- **Registration (mobile-first):** owner scans the sticker (MLKit) → app opens `/t/{code}` → if
  `UNREGISTERED`, authenticated user registers ownership (`ownerId`, `itemLabel`) → status `ACTIVE`.
- **Report lost:** owner marks tracker `REPORTED_LOST`.
- **Auto-notify on find:** when staff log a found item, they can scan/enter a tracker code found on
  the item. If that tracker is `ACTIVE`/`REPORTED_LOST`, the system links `Tracker.linkedItemId` and
  **notifies the owner** (in-app + push + optional messenger/email) that their item appears to be
  found, with claim instructions. Tracker → `RECOVERED` on collection.
- **Privacy:** finders never see the owner's contact info; contact is brokered by the platform.

---

## 8. Pages & Routes (App Router)

Route groups: `(public)`, `(app)` staff/admin dashboard, `(admin)` superadmin, `(auth)`.
Tenant resolution: by host (custom domain / subdomain) or `?t=slug`, resolved server-side into
request context. Dashboard uses the **side + top nav** shells from the mocks; public uses the
glass-card hero.

### 8.1 Public / Default user (matches mock "Public Search" + "Claim")
| Path | Description |
|---|---|
| `/` | Search hub: text search + image-match dropzone (glass cards), "Potential Matches" bento grid (blurred), "Report Lost Item" CTA. |
| `/search` | Results view for text/image query; match cards with confidence, category, area, date; "This is mine" → claim. Filters sidebar (category, date range, radius). |
| `/item/[id]` | Limited match detail (blurred/masked); primary action initiates a claim. No full reveal. |
| `/claim/[reference]` | Claim confirmation & **collection instructions** (where to go, office hours, what to bring, map), notification toggle, masked contact. (Mock "Match Confirmed".) |
| `/t/[code]` | Tracker landing (scan target): register ownership or view status. |
| `/report-lost` | Register a lost item (optionally tied to a tracker) to be notified on find. |

### 8.2 Staff / Admin dashboard (matches mock "Staff Inventory Dashboard" + "Tracker Registration")
| Path | Description | Min role |
|---|---|---|
| `/dashboard` | Overview: stat tiles (Total, Available, Pending Claims, Returned Today), recent activity. | Staff |
| `/inventory` | Inventory table + filters + search; row → detail; "Add New Item" modal; Export CSV. | Staff |
| `/inventory/new` | Full "Log Found Item" form (photos, category, location w/ map pin, date, notes). | Staff |
| `/inventory/[id]` | Item detail/edit: photos (multi), embeddings status, status transitions, linked tracker/claims. | Staff |
| `/claims` | Claim Center: queue of INITIATED/VERIFIED claims; verify → approve → mark collected. | Staff |
| `/trackers` | Tracker registration + "My/Issued Trackers" grid; batch issuance. | Staff (register) / Admin (batches) |
| `/locations` | Manage locations + map. | Staff |
| `/reports` | Inventory & claims reports, auditing/status; CSV export. | Staff (view) / Admin (full) |
| `/users` | Manage users & roles (invite/create/deactivate). | Admin |
| `/settings` | Tenant branding (white-label), matching thresholds, office hours, messenger config. | Admin |

### 8.3 SuperAdmin
| Path | Description |
|---|---|
| `/admin/tenants` | List/create/configure tenants (branding, host, plan, feature flags). |
| `/admin/tenants/[id]` | Tenant detail: users, usage, provisioning, disable/enable. |
| `/admin/system` | Global settings, embedding model config, health. |

### 8.4 Auth
| Path | Description |
|---|---|
| `/login` | Username + password. Rate-limited. |
| `/logout` | Server action; destroys session. |

---

## 9. Authentication & Session (basic username/password, seeded admin)

**Requirements met:** basic username + password only; DB seeded with an initial admin.

- **Hashing:** argon2id (`@node-rs/argon2`) with sane params (memory ≥ 19 MiB, iterations ≥ 2,
  parallelism 1; tune). Never store plaintext; never log passwords.
- **Sessions:** opaque, high-entropy token (32 bytes) issued on login; only its **hash** stored in
  `Session`. Set as `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Sliding expiry (e.g., 7d idle / 30d
  absolute). Server validates by hashing the cookie and looking up the row. Logout deletes the row.
- **Login flow:** `POST /api/auth/login` → validate (Zod) → constant-time username lookup → verify
  argon2 → create session → set cookie → audit log. Generic error on failure (no user enumeration).
- **Rate limiting:** per-IP + per-username throttling on login (Redis sliding window); lockout/backoff
  after repeated failures.
- **Seeding (`prisma/seed.ts`):** creates a default Tenant (`demo`) and a **SuperAdmin** +/or tenant
  **Admin** from env (`SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`), argon2-hashed, idempotent
  (upsert). The seed **must** require a password from env and must never hard-code a real credential.
- **Alternative:** `next-auth@^5` Credentials provider + Prisma adapter is acceptable; if used, still
  enforce role/tenant checks in the DAL and prefer database sessions.

---

## 10. API Surface (Route Handlers + Server Actions)

All endpoints: Zod-validated inputs, session + RBAC + tenant scoping via DAL, structured errors,
audit logging on mutations. Prefer **Server Actions** for form mutations inside the dashboard; expose
**Route Handlers** for the mobile app, webhooks, and public JSON needs. JSON, `Content-Type`-checked,
CSRF-protected for cookie-auth mutations (double-submit token or origin check).

### 10.1 Auth
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | public | Authenticate, set session cookie |
| POST | `/api/auth/logout` | authed | Destroy session |
| GET | `/api/auth/me` | authed | Current user + role + tenant |

### 10.2 Inventory / Items
| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/api/items` | Staff | List/filter/paginate inventory (query: category, status, date, location, q) |
| POST | `/api/items` | Staff | Create found item |
| GET | `/api/items/:id` | Staff | Item detail |
| PATCH | `/api/items/:id` | Staff | Update fields / status transition |
| DELETE | `/api/items/:id` | Admin | Soft-delete/archive |
| POST | `/api/items/:id/photos` | Staff | Attach photo (after presigned upload); triggers embedding |
| DELETE | `/api/items/:id/photos/:photoId` | Staff | Remove photo |
| POST | `/api/uploads/presign` | Staff | Get presigned PUT URL (validated content-type/size) |

### 10.3 Search (public/Default)
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/api/search/text` | Default | Hybrid text search (embedding + FTS); returns masked matches |
| POST | `/api/search/image` | Default | Embed query image → KNN; returns masked matches |

### 10.4 Claims
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/api/claims` | Default | Initiate claim on a matched item → returns reference |
| GET | `/api/claims` | Staff | Claim queue (filter by status) |
| GET | `/api/claims/:id` | Staff/owner | Claim detail |
| PATCH | `/api/claims/:id` | Staff | Verify / approve / reject / mark collected (status machine) |

### 10.5 Trackers
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/api/trackers/batches` | Admin | Issue a batch → generate codes + printable QR set |
| GET | `/api/trackers` | Staff/Default | List (issued for staff; owned for default) |
| GET | `/api/trackers/:code` | authed | Resolve tracker status (scan landing) |
| POST | `/api/trackers/:code/register` | Default+ | Claim ownership of an UNREGISTERED tracker |
| POST | `/api/trackers/:code/report-lost` | owner | Mark REPORTED_LOST |
| POST | `/api/trackers/:code/link` | Staff | Link a found item to a tracker → notify owner |
| GET | `/api/trackers/:id/qr.png` | Staff | Render QR image for printing |

### 10.6 Locations, Users, Tenants, Reports
| Method | Path | Role | Purpose |
|---|---|---|---|
| GET/POST | `/api/locations` | Staff | Manage locations (with lat/lng) |
| PATCH/DELETE | `/api/locations/:id` | Staff | Update/remove |
| GET/POST | `/api/users` | Admin | List/create users (role assignment) |
| PATCH | `/api/users/:id` | Admin | Update role / deactivate |
| GET/POST | `/api/tenants` | SuperAdmin | Manage tenants |
| PATCH | `/api/tenants/:id` | SuperAdmin/Admin(own branding) | Update tenant/branding/settings |
| GET | `/api/reports/inventory` | Staff | Inventory status report (counts by status/category/location) |
| GET | `/api/reports/claims` | Staff | Claim throughput / return rate |
| GET | `/api/reports/export?type=…` | Staff | CSV export (streamed) |

### 10.7 Webhooks (Messenger / WhatsApp)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/webhooks/messenger` | Meta verification handshake (`hub.challenge`) |
| POST | `/api/webhooks/messenger` | Inbound Messenger events (verify `X-Hub-Signature-256`) |
| GET | `/api/webhooks/whatsapp` | Meta verification handshake |
| POST | `/api/webhooks/whatsapp` | Inbound WhatsApp Cloud API messages (verify signature) |

### 10.8 System
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness/readiness (DB, Redis, storage checks) |

**Standard response envelope:** `{ data, error, meta }`. Errors: stable `code` + safe `message`;
never leak internals. Pagination: cursor or `page/pageSize`; always tenant-scoped.

---

## 11. Messenger / WhatsApp Bot Flow

Goal: users search lost items with zero install.

- **Provider:** Meta **Messenger Platform** (Facebook Page) + **WhatsApp Cloud API** (Graph API).
  Each tenant configures its own Page/WA number + tokens in `/settings` (stored encrypted).
- **Verification:** webhook GET handshake echoes `hub.challenge`; every POST verifies
  `X-Hub-Signature-256` (HMAC-SHA256 with the app secret). Reject on mismatch.
- **Conversation:**
  1. User sends text ("lost blue backpack") or an image.
  2. Webhook resolves/creates a `MessengerIdentity` (rate-limited per external id).
  3. Text → `/search/text`; image → download media (via Graph media URL) → `/search/image`.
  4. Reply with **masked** match indication(s) + a deep link into the web claim flow
     (`/search` / `/item/:id`) to complete pickup. No full images or PII in chat.
- **Notifications:** when a tracker-tagged item is found, and the owner has a linked messenger
  identity + opted in, send a template/notification message (respecting WhatsApp's messaging-window &
  template rules).
- **Privacy:** store only a hashed external id; provide opt-out; do not send sensitive item photos
  over chat.

---

## 12. Reporting & Auditing

- **Inventory report:** counts by status/category/location, aging (items > N days), returned-today.
- **Claims report:** initiated vs collected, average time-to-return, rejection rate.
- **Audit log:** all privileged actions (login, role change, item delete, claim decisions, tracker
  linking, branding changes) with actor, tenant, IP, UA, diff. Read-only UI for Admin; retained per
  policy.
- **Exports:** CSV (streamed) for inventory & claims. Scoped to tenant + role.

---

## 13. Mobile App (Capacitor MVP)

- Wraps the Next.js web app; native bridges for:
  - **Camera / multi-photo** (`@capacitor/camera`) → staff item logging with several photos.
  - **QR scan** (`@capacitor-mlkit/barcode-scanning`) → tracker register / staff link-on-find.
  - **Push** (`@capacitor/push-notifications` + FCM/APNs) → tracker "found" alerts, claim updates.
  - **Geolocation** (`@capacitor/geolocation`) → suggest location when logging.
  - **Preferences/Filesystem** → session token cache, offline photo staging.
- Auth: same session cookie / bearer token; secure storage of the session on device.
- Primary mobile journeys: **report/log found item** and **register tracker** (both mobile-first per
  requirements).

---

## 14. Third-Party Services (summary)

| Service | Use | Notes |
|---|---|---|
| **Voyage AI** (`voyage-multimodal-3.5`) | Text+image embeddings for matching | API key server-side only; 1024-dim; input_type query/document |
| **Railway** | Hosting: Next.js app, Postgres(+pgvector), Redis, object storage, worker | Env vars via Railway; volumes for storage |
| **PostgreSQL 17 + pgvector** | Primary DB + vector search | HNSW cosine index |
| **S3-compatible object storage** | Item photos, QR assets, media | MinIO (dev), Railway store (prod); presigned URLs |
| **Redis** | Sessions cache, rate limiting, queues | ioredis |
| **Meta Messenger + WhatsApp Cloud API** | Chat search + notifications | Per-tenant tokens, signature verification |
| **Map tiles** (MapLibre + MapTiler/Protomaps) | Location pins & collection map | Provider key configurable |
| **FCM / APNs** | Mobile push | Via Capacitor |
| **Sentry** (optional) | Error monitoring | Scrub PII |
| **Email/SMS** (optional: Resend/Postmark/Twilio) | Notifications fallback | Optional MVP+ |

---

## 15. Environment & Dev Configuration

### 15.1 `.env` (server; never committed — provide `.env.example`)
```
# App
NODE_ENV=development
APP_URL=http://localhost:3000
SESSION_COOKIE_NAME=b2y_session

# Database (Postgres + pgvector)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/back2you?schema=public

# Redis
REDIS_URL=redis://localhost:6379

# Object storage (S3-compatible / MinIO in dev)
S3_ENDPOINT=http://localhost:9000
S3_REGION=us-east-1
S3_BUCKET=back2you
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
S3_FORCE_PATH_STYLE=true

# Voyage AI
VOYAGE_API_KEY=__set_me__
VOYAGE_EMBED_MODEL=voyage-multimodal-3.5
VOYAGE_EMBED_DIM=1024

# Maps
MAP_TILE_PROVIDER=maptiler
MAP_TILE_KEY=__set_me__

# Meta (per-tenant values live in DB; app-level for the platform Page/app if any)
META_APP_SECRET=__set_me__
META_VERIFY_TOKEN=__set_me__

# Seed admin (required by prisma/seed.ts; do NOT hard-code real creds)
SEED_TENANT_SLUG=demo
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=__set_me__
```

### 15.2 `docker-compose.yml` (dev services only)
Services: **postgres** (image `pgvector/pgvector:pg17`), **redis** (`redis:7`), **minio**
(`minio/minio`) + a `createbuckets` init container, optional **mailpit** for email testing.
Named volumes for persistence; healthchecks; ports 5432/6379/9000/9001. The Next.js app runs on the
host (`pnpm dev`), not in compose, for fast HMR.

### 15.3 Scripts (package.json)
`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:e2e`, `db:migrate`, `db:generate`,
`db:seed`, `db:studio`, `format`.

---

## 16. Deployment (Railway)

- **Services:** `web` (Next.js), `postgres` (pgvector image or plugin), `redis`, `storage` (MinIO
  template or volume-backed), optional `worker` (BullMQ consumer).
- **Build:** `pnpm install --frozen-lockfile && pnpm build`; start `pnpm start`. Node 22.
- **Migrations:** run `prisma migrate deploy` (+ the pgvector custom migration) on release; seed once
  via a one-off command.
- **Config:** all secrets via Railway variables; reference service URLs via Railway's provided vars.
- **Health:** `/api/health` for Railway healthcheck. Zero-downtime deploys; run DB migration as a
  pre-deploy step.
- **White-label deploys:** either multi-tenant single deploy (host-based tenant resolution) or
  per-tenant dedicated deploy with templated branding/manifest.

---

## 17. Acceptance Criteria (MVP "done")

1. Staff can log a found item with ≥1 photo, category, location (map pin), date, notes; photos embed
   into pgvector automatically.
2. A Default user can text-search and image-search and receive **masked** match indications only;
   full item is never revealed pre-verification.
3. A user can initiate a claim, receive a reference + collection instructions (with map & office
   hours), and staff can verify → approve → mark collected.
4. A user can register a tracker (mobile QR scan) to own it; when staff link that tracker to a found
   item, the owner is notified.
5. RBAC + tenant isolation enforced server-side; Admin manages users, Staff cannot.
6. Messenger/WhatsApp search returns masked matches with signature-verified webhooks.
7. White-label: a tenant's primary color + logo + name re-skin the app via tokens; contrast validated.
8. Basic username/password auth with a seeded admin; sessions secure; login rate-limited.
9. Reports (inventory + claims) and CSV export work and are tenant/role scoped.
10. Runs locally via docker-compose + `pnpm dev`; deploys to Railway; all deps on current stable
    majors; `pnpm audit` clean of high/critical.
