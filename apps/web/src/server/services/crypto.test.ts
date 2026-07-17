import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  decryptSecret,
  encryptSecret,
  EncryptionNotConfiguredError,
  hashExternalId,
  verifyMetaSignature,
} from "./crypto";

const KEY = "test-token-encryption-key-at-least-16-chars";

describe("encryptSecret / decryptSecret (AES-256-GCM)", () => {
  it("round-trips a secret", () => {
    const token = "EAAG_super_secret_page_token_123";
    const packed = encryptSecret(token, KEY);
    expect(packed).toMatch(/^v1:/);
    expect(packed).not.toContain(token); // ciphertext never contains the plaintext
    expect(decryptSecret(packed, KEY)).toBe(token);
  });

  it("produces a fresh IV each call (no deterministic ciphertext)", () => {
    const a = encryptSecret("same", KEY);
    const b = encryptSecret("same", KEY);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, KEY)).toBe("same");
    expect(decryptSecret(b, KEY)).toBe("same");
  });

  it("fails authentication when the ciphertext is tampered", () => {
    const packed = encryptSecret("secret", KEY);
    const parts = packed.split(":");
    const ct = Buffer.from(parts[3]!, "base64");
    ct[0] = (ct[0] ?? 0) ^ 0xff; // flip a byte
    parts[3] = ct.toString("base64");
    expect(() => decryptSecret(parts.join(":"), KEY)).toThrow();
  });

  it("fails to decrypt with the wrong key", () => {
    const packed = encryptSecret("secret", KEY);
    expect(() => decryptSecret(packed, "a-totally-different-key-16chars+")).toThrow();
  });

  it("rejects a malformed envelope", () => {
    expect(() => decryptSecret("not-a-valid-envelope", KEY)).toThrow();
    expect(() => decryptSecret("v2:a:b:c", KEY)).toThrow();
  });

  it("throws EncryptionNotConfiguredError when no key is available", () => {
    // No explicit secret + no env key in the test environment.
    expect(() => encryptSecret("x")).toThrow(EncryptionNotConfiguredError);
  });
});

describe("verifyMetaSignature (X-Hub-Signature-256 HMAC)", () => {
  const secret = "app-secret";
  const body = JSON.stringify({ object: "page", entry: [] });
  const sign = (b: string, s = secret) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;

  it("accepts a correct signature over the RAW body", () => {
    expect(verifyMetaSignature(body, sign(body), secret)).toBe(true);
  });

  it("rejects a signature computed with the wrong secret", () => {
    expect(verifyMetaSignature(body, sign(body, "wrong"), secret)).toBe(false);
  });

  it("rejects a signature over a different body (tampered payload)", () => {
    expect(verifyMetaSignature(body + " ", sign(body), secret)).toBe(false);
  });

  it("rejects a missing or malformed header", () => {
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=deadbeef", secret)).toBe(false);
    expect(verifyMetaSignature(body, "garbage", secret)).toBe(false);
  });

  it("fails closed with no app secret", () => {
    expect(verifyMetaSignature(body, sign(body), "")).toBe(false);
  });
});

describe("hashExternalId", () => {
  it("is deterministic and never returns the raw id", () => {
    const psid = "1234567890";
    const h = hashExternalId("MESSENGER", psid);
    expect(h).toBe(hashExternalId("MESSENGER", psid));
    expect(h).not.toContain(psid);
    expect(h).toMatch(/^[a-f0-9]{64}$/);
  });

  it("is channel-scoped (same id on two channels differs)", () => {
    expect(hashExternalId("MESSENGER", "1")).not.toBe(hashExternalId("WHATSAPP", "1"));
  });
});
