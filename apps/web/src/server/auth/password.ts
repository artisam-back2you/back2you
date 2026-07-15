import "server-only";

import { randomBytes } from "node:crypto";

import { hash, verify } from "@node-rs/argon2";

/**
 * Password hashing (SPEC §9, AGENT.md §5).
 *
 * argon2id via `@node-rs/argon2` with OWASP-aligned parameters. The password is
 * NEVER stored or logged in plaintext; only the argon2id encoded hash (which
 * embeds its own salt + params) is persisted in `User.passwordHash`.
 *
 * `verifyPassword()` is constant-time by construction (argon2 verify does not
 * short-circuit). To defeat *user-enumeration via timing*, the login path hashes
 * a decoy when no user matches — `verifyDummyPassword()` performs a real argon2
 * verification against `DUMMY_HASH` so the failure path costs the same as a
 * wrong-password path (see `login.ts`).
 */

/**
 * argon2id parameters. Meets/exceeds the SPEC §9 / AGENT.md §5 floor
 * (memory ≥ 19 MiB, iterations ≥ 2, parallelism 1). Tune upward as hardware
 * allows; changing these does not break existing hashes (params are encoded in
 * each hash string and read back at verify time).
 */
export const ARGON2_OPTIONS = {
  // `algorithm` is intentionally omitted: @node-rs/argon2 defaults to Argon2id
  // (verified: the encoded hash begins `$argon2id$`). We avoid importing the
  // `Algorithm` const enum, which is incompatible with `verbatimModuleSyntax`.
  /** 19 MiB, expressed in KiB (19 * 1024). */
  memoryCost: 19_456,
  /** Iterations (time cost). */
  timeCost: 3,
  /** Lanes. Keep at 1 per SPEC (deterministic, single-threaded). */
  parallelism: 1,
} as const;

/** Hash a plaintext password with argon2id. Returns the encoded hash string. */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/**
 * Verify a plaintext password against a stored argon2id hash. Returns `false`
 * (never throws) on any mismatch or malformed hash — fail closed.
 */
export async function verifyPassword(
  storedHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    // A malformed/foreign hash must read as "wrong password", not an error.
    return false;
  }
}

/**
 * A real argon2id hash of a random, unknowable value, computed once on first use
 * and cached. Fed to `verify` on the "unknown username" branch so that branch
 * spends the same CPU as a genuine wrong-password verify — making the two
 * timing-indistinguishable. The plaintext behind it is random bytes that are
 * discarded, so it can never be a real credential.
 */
let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    // 32 random bytes hex — unknowable, never a real password.
    const decoy = randomBytes(32).toString("hex");
    dummyHashPromise = hashPassword(decoy);
  }
  return dummyHashPromise;
}

/**
 * Burn an argon2 verification against the decoy hash and return `false`. Called
 * on the "user not found" branch of login so unknown-user and wrong-password
 * responses have the same timing profile (no enumeration oracle).
 */
export async function verifyDummyPassword(password: string): Promise<false> {
  const decoyHash = await getDummyHash();
  // Result is always false (the decoy plaintext is unknowable); we run the real
  // verify purely to match the CPU cost of the wrong-password path.
  await verifyPassword(decoyHash, password);
  return false;
}
