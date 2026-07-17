import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

import { env } from "@/lib/env";

/**
 * App-level cryptography for the Meta bot (issue #14; AGENT.md §4/§6, SPEC §11).
 *
 * Two independent concerns, both from scratch (the codebase had no HMAC / AES
 * before this):
 *   1. AES-256-GCM at-rest encryption for per-tenant Meta Page/WA tokens, so a
 *      DB/`settings`-JSON dump never leaks a usable token.
 *   2. HMAC-SHA256 verification of Meta's `X-Hub-Signature-256` webhook header,
 *      the CSRF-equivalent for an unauthenticated external POST.
 * Plus a one-way hash for external ids (PSID / WA phone) so we store only the
 * hash, never the raw identifier (SPEC §11 privacy).
 *
 * The AES key is DERIVED from `TOKEN_ENCRYPTION_KEY` via SHA-256, so any
 * sufficiently-long secret (hex, base64, passphrase) yields a valid 32-byte key.
 * Every function takes an optional explicit secret so it is pure + unit-testable
 * without touching `env` (matching the `deps`-seam convention elsewhere).
 */

const IV_BYTES = 12; // 96-bit nonce — the GCM standard.
const VERSION = "v1"; // envelope version, so the format can evolve.
/** Fixed application salt for the key-derivation KDF (the secret is the entropy). */
const KEY_SALT = Buffer.from("back2you.meta.token.v1");
/** Derived keys are cached per-secret so the (deliberately slow) scrypt runs ONCE
 *  per process — not on every webhook decrypt. */
const keyCache = new Map<string, Buffer>();

/** Thrown when encryption is requested but no `TOKEN_ENCRYPTION_KEY` is set. */
export class EncryptionNotConfiguredError extends Error {
  constructor() {
    super("TOKEN_ENCRYPTION_KEY is not set; cannot encrypt/decrypt tenant secrets.");
    this.name = "EncryptionNotConfiguredError";
  }
}

/**
 * Derive the 32-byte AES-256 key from the configured (or explicit) secret via
 * scrypt — a deliberately slow KDF, so even a low-entropy `TOKEN_ENCRYPTION_KEY`
 * passphrase resists brute force (review note). Memoized per secret: scrypt runs
 * once per process, never on the per-message decrypt path.
 */
function deriveKey(explicit?: string): Buffer {
  const secret = explicit ?? env.TOKEN_ENCRYPTION_KEY;
  if (!secret) throw new EncryptionNotConfiguredError();
  let key = keyCache.get(secret);
  if (!key) {
    key = scryptSync(secret, KEY_SALT, 32); // 32 bytes for AES-256
    keyCache.set(secret, key);
  }
  return key;
}

/** True when the platform can encrypt tenant secrets (a key is configured). */
export function isEncryptionConfigured(): boolean {
  return Boolean(env.TOKEN_ENCRYPTION_KEY);
}

/**
 * Encrypt a secret for at-rest storage. Output is a self-describing string
 * `v1:<iv>:<tag>:<ciphertext>` (all base64) — safe to drop into `settings` JSON.
 */
export function encryptSecret(plaintext: string, secret?: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

/**
 * Decrypt a value produced by {@link encryptSecret}. GCM authentication makes
 * any tamper (ciphertext, IV, or tag) throw rather than return garbage.
 */
export function decryptSecret(packed: string, secret?: string): string {
  const parts = packed.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("Malformed ciphertext envelope.");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = deriveKey(secret);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64!, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64!, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64!, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * Verify Meta's `X-Hub-Signature-256` header (`sha256=<hex hmac of RAW body>`).
 * The RAW request bytes MUST be passed — Meta signs the exact payload, so any
 * re-serialization of parsed JSON would fail. Constant-time compare; absence,
 * malformed header, wrong length, or mismatch all read as `false` (fail closed).
 */
export function verifyMetaSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  appSecret?: string,
): boolean {
  const secret = appSecret ?? env.META_APP_SECRET;
  if (!secret || !signatureHeader) return false;
  const match = /^sha256=([a-f0-9]+)$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(match[1]!, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * One-way hash of an external chat identifier (Messenger PSID / WhatsApp phone).
 * We persist only this hash on `MessengerIdentity.externalId` so the raw
 * platform id never sits in our DB (SPEC §11). Channel-scoped so the same
 * numeric id on two channels can't collide.
 */
export function hashExternalId(channel: string, externalId: string): string {
  return createHash("sha256").update(`${channel}:${externalId}`).digest("hex");
}
