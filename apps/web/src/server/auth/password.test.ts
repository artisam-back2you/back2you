import { describe, expect, it } from "vitest";

import {
  ARGON2_OPTIONS,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "./password";

/**
 * Password hashing (SPEC §9, AGENT.md §5). Proves argon2id round-trips, that the
 * hash never leaks the plaintext, that the parameters meet the security floor,
 * and that verification fails closed on malformed input.
 */

describe("password hashing (argon2id)", () => {
  it("meets the SPEC §9 parameter floor (mem ≥ 19 MiB, iters ≥ 2, p = 1)", () => {
    expect(ARGON2_OPTIONS.memoryCost).toBeGreaterThanOrEqual(19_456);
    expect(ARGON2_OPTIONS.timeCost).toBeGreaterThanOrEqual(2);
    expect(ARGON2_OPTIONS.parallelism).toBe(1);
  });

  it("hashes to an argon2id string that never contains the plaintext", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain("correct horse battery staple");
  });

  it("produces a different hash each time (random salt)", async () => {
    const a = await hashPassword("same-password");
    const b = await hashPassword("same-password");
    expect(a).not.toBe(b);
  });

  it("verifies a correct password", async () => {
    const hash = await hashPassword("s3cret-pass");
    await expect(verifyPassword(hash, "s3cret-pass")).resolves.toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("s3cret-pass");
    await expect(verifyPassword(hash, "wrong-pass")).resolves.toBe(false);
  });

  it("fails closed (false, no throw) on a malformed hash", async () => {
    await expect(verifyPassword("not-a-hash", "whatever")).resolves.toBe(false);
  });

  it("verifyDummyPassword always returns false", async () => {
    await expect(verifyDummyPassword("anything")).resolves.toBe(false);
  });
});
