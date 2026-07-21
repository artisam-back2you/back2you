/**
 * Typed, validated environment (SPEC §15.1, AGENT.md §1 / §6).
 *
 * Single source of truth for configuration. Import `env` instead of reading
 * `process.env` directly so that:
 *   - every value is parsed & validated with Zod (fail fast on missing/invalid);
 *   - server-only secrets can NEVER leak into the client bundle. This module
 *     has NO `client` vars and NO `NEXT_PUBLIC_*` — `@t3-oss/env-nextjs` throws
 *     if any server variable is accessed from client code.
 *
 * Validation is skipped ONLY during the production BUILD phase (`next build`)
 * and when `SKIP_ENV_VALIDATION` is set, so CI / Docker image builds succeed
 * without runtime secrets. At actual server boot (`next dev` / `next start`) the
 * schema runs and the process fails with a clear error if a required var is
 * missing or malformed. See `instrumentation.ts` for the boot-time trigger.
 */
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Server-only variables. NONE of these may be exposed to the browser.
   * Required-with-no-default vars are the ones the app genuinely cannot run
   * without; truly-optional integrations (Voyage, Maps, Meta, email) are
   * `.optional()` so the app boots and builds before those features land — the
   * consuming feature validates its own key at point of use.
   */
  server: {
    // --- App ---
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    APP_URL: z.string().url().default("http://localhost:3000"),
    SESSION_COOKIE_NAME: z.string().min(1).default("b2y_session"),

    // --- Database (Postgres + pgvector) — required ---
    DATABASE_URL: z
      .string()
      .url()
      .refine((u) => u.startsWith("postgres"), {
        message: "DATABASE_URL must be a postgres:// / postgresql:// URL",
      }),

    // --- Redis — required ---
    REDIS_URL: z
      .string()
      .url()
      .refine((u) => u.startsWith("redis"), {
        message: "REDIS_URL must be a redis:// / rediss:// URL",
      }),

    // --- Object storage (S3-compatible / MinIO in dev) — required ---
    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_BUCKET: z.string().min(1).default("back2you"),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    // Path-style addressing is required for MinIO; accepts true/false/1/0.
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false", "1", "0"])
      .default("true")
      .transform((v) => v === "true" || v === "1"),

    // --- Voyage AI (embeddings) — key optional until the matching epic ---
    VOYAGE_API_KEY: z.string().min(1).optional(),
    VOYAGE_EMBED_MODEL: z.string().min(1).default("voyage-multimodal-3.5"),
    VOYAGE_EMBED_DIM: z.coerce.number().int().positive().default(1024),

    // --- Maps — provider key optional until maps land ---
    MAP_TILE_PROVIDER: z.string().min(1).default("maptiler"),
    MAP_TILE_KEY: z.string().min(1).optional(),

    // --- Meta (Messenger / WhatsApp) — optional at platform level ---
    META_APP_SECRET: z.string().min(1).optional(),
    META_VERIFY_TOKEN: z.string().min(1).optional(),
    // App-level symmetric key for encrypting per-tenant Meta tokens AT REST
    // (AGENT.md §6; issue #14). Optional — the bot is an optional integration —
    // but REQUIRED before any tenant can save a Meta token (enforced at the DAL).
    // Any sufficiently-long secret works; a 32-byte AES-256-GCM key is derived
    // from it via SHA-256, so hex/base64/passphrase are all accepted.
    TOKEN_ENCRYPTION_KEY: z.string().min(16).optional(),

    // --- Push / FCM HTTP v1 (optional; issue #51) — the PUSH channel is a
    //     no-op unless BOTH are set (like the SMTP/Voyage/Meta adapters).
    //     FCM_SERVICE_ACCOUNT_JSON is the full service-account JSON (one line);
    //     iOS rides through FCM too, so no separate APNs config is needed. ---
    FCM_PROJECT_ID: z.string().min(1).optional(),
    FCM_SERVICE_ACCOUNT_JSON: z
      .string()
      .min(2)
      .refine(
        (s) => {
          try {
            const v = JSON.parse(s) as { client_email?: string; private_key?: string };
            return Boolean(v.client_email && v.private_key);
          } catch {
            return false;
          }
        },
        { message: "FCM_SERVICE_ACCOUNT_JSON must be service-account JSON with client_email + private_key" },
      )
      .optional(),
    // --- Android App Links (optional; issue #52) — both must be set before
    //     /.well-known/assetlinks.json asserts a statement. Package matches the
    //     Capacitor CAP_APP_ID; fingerprints are comma-separated SHA-256 prints
    //     of the app's signing cert(s) (`keytool -list -v`). ---
    ANDROID_APP_PACKAGE: z.string().min(1).optional(),
    ANDROID_CERT_FINGERPRINTS: z.string().min(1).optional(),

    // --- Email / SMTP (optional; Mailpit in local dev) ---
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),

    // --- Seed admin (consumed by prisma/seed.ts — SPEC §9). Password stays
    //     optional here; the seed script itself MUST fail if it is unset so we
    //     never boot/build the app just to run a seed. ---
    SEED_TENANT_SLUG: z.string().min(1).default("demo"),
    SEED_ADMIN_USERNAME: z.string().min(1).default("admin"),
    SEED_ADMIN_PASSWORD: z.string().min(1).optional(),
  },

  /**
   * Client (browser-exposed) variables. Secrets must NEVER become `NEXT_PUBLIC_*`
   * (AGENT.md §1, §15). The only values here are the map tile provider + its
   * public tile key: MapLibre runs in the browser and fetches tiles directly, so
   * the tile key is inherently client-visible. MapTiler / Protomaps keys are
   * publishable, domain-restrictable tokens — not server secrets. The server
   * secrets (`MAP_TILE_KEY`, DB, S3, Voyage, Meta) stay server-only above.
   */
  client: {
    NEXT_PUBLIC_MAP_TILE_PROVIDER: z
      .enum(["maptiler", "protomaps", "none"])
      .default("none"),
    NEXT_PUBLIC_MAP_TILE_KEY: z.string().min(1).optional(),
  },

  /**
   * In the Next.js edge/runtime, `process.env` is not a plain object, so
   * destructuring is required for the client vars to be inlined. With no client
   * vars we still list the server ones consumed at runtime.
   */
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    APP_URL: process.env.APP_URL,
    SESSION_COOKIE_NAME: process.env.SESSION_COOKIE_NAME,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_REGION: process.env.S3_REGION,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
    VOYAGE_API_KEY: process.env.VOYAGE_API_KEY,
    VOYAGE_EMBED_MODEL: process.env.VOYAGE_EMBED_MODEL,
    VOYAGE_EMBED_DIM: process.env.VOYAGE_EMBED_DIM,
    MAP_TILE_PROVIDER: process.env.MAP_TILE_PROVIDER,
    MAP_TILE_KEY: process.env.MAP_TILE_KEY,
    META_APP_SECRET: process.env.META_APP_SECRET,
    META_VERIFY_TOKEN: process.env.META_VERIFY_TOKEN,
    TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY,
    FCM_PROJECT_ID: process.env.FCM_PROJECT_ID,
    FCM_SERVICE_ACCOUNT_JSON: process.env.FCM_SERVICE_ACCOUNT_JSON,
    ANDROID_APP_PACKAGE: process.env.ANDROID_APP_PACKAGE,
    ANDROID_CERT_FINGERPRINTS: process.env.ANDROID_CERT_FINGERPRINTS,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SEED_TENANT_SLUG: process.env.SEED_TENANT_SLUG,
    SEED_ADMIN_USERNAME: process.env.SEED_ADMIN_USERNAME,
    SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD,
    NEXT_PUBLIC_MAP_TILE_PROVIDER: process.env.NEXT_PUBLIC_MAP_TILE_PROVIDER,
    NEXT_PUBLIC_MAP_TILE_KEY: process.env.NEXT_PUBLIC_MAP_TILE_KEY,
  },

  /**
   * Skip validation during the production build (route/page modules are
   * evaluated by `next build` without runtime secrets) and whenever
   * `SKIP_ENV_VALIDATION` is set (CI / Docker). Runtime boot still validates.
   */
  skipValidation:
    !!process.env.SKIP_ENV_VALIDATION ||
    process.env.NEXT_PHASE === "phase-production-build",

  /** Treat empty strings as "unset" so blank .env lines don't pass `min(1)`. */
  emptyStringAsUndefined: true,
});
