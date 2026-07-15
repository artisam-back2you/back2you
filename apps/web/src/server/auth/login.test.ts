import { describe, expect, it, vi } from "vitest";

import { authenticate, type AuthUserReader } from "./login";
import { Role } from "@/generated/prisma/enums";

/**
 * Credential authentication (SPEC §9). The critical property under test: NO USER
 * ENUMERATION — unknown user, inactive user, and wrong password are
 * indistinguishable (all return `null`, all spend exactly one verification).
 */

const HASH = "$argon2id$stored-hash-for-known-user";

function reader(row: Parameters<typeof mkRow>[0] | null): AuthUserReader {
  const stored = row ? mkRow(row) : null;
  return {
    user: {
      findFirst: async ({ where }) =>
        stored &&
        stored.username === where.username &&
        stored.tenantId === where.tenantId
          ? stored
          : null,
    },
  };
}

function mkRow(o: {
  username: string;
  tenantId: string | null;
  isActive?: boolean;
}) {
  return {
    id: "u1",
    role: Role.ADMIN,
    tenantId: o.tenantId,
    username: o.username,
    name: "Ada Admin",
    passwordHash: HASH,
    isActive: o.isActive ?? true,
  };
}

describe("authenticate()", () => {
  it("returns the trusted identity on a correct password", async () => {
    const verify = vi.fn(async (h: string, p: string) => h === HASH && p === "right");
    const verifyDummy = vi.fn(async () => false as const);

    const user = await authenticate(
      { username: "admin", password: "right", tenantId: "t1" },
      { prisma: reader({ username: "admin", tenantId: "t1" }), verify, verifyDummy },
    );

    expect(user).toEqual({
      userId: "u1",
      role: Role.ADMIN,
      tenantId: "t1",
      username: "admin",
      name: "Ada Admin",
    });
    expect(verify).toHaveBeenCalledOnce();
    expect(verifyDummy).not.toHaveBeenCalled();
  });

  it("returns null for a WRONG password (and spends a real verify)", async () => {
    const verify = vi.fn(async () => false);
    const verifyDummy = vi.fn(async () => false as const);

    const result = await authenticate(
      { username: "admin", password: "wrong", tenantId: "t1" },
      { prisma: reader({ username: "admin", tenantId: "t1" }), verify, verifyDummy },
    );

    expect(result).toBeNull();
    expect(verify).toHaveBeenCalledOnce();
    expect(verifyDummy).not.toHaveBeenCalled();
  });

  it("returns null for an UNKNOWN user (and spends a decoy verify)", async () => {
    const verify = vi.fn(async () => true);
    const verifyDummy = vi.fn(async () => false as const);

    const result = await authenticate(
      { username: "ghost", password: "whatever", tenantId: "t1" },
      { prisma: reader(null), verify, verifyDummy },
    );

    expect(result).toBeNull();
    // The decoy path runs; the real verify is NOT reached (no hash to compare).
    expect(verifyDummy).toHaveBeenCalledOnce();
    expect(verify).not.toHaveBeenCalled();
  });

  it("returns null for a DEACTIVATED user (decoy verify, no reveal)", async () => {
    const verify = vi.fn(async () => true);
    const verifyDummy = vi.fn(async () => false as const);

    const result = await authenticate(
      { username: "admin", password: "right", tenantId: "t1" },
      {
        prisma: reader({ username: "admin", tenantId: "t1", isActive: false }),
        verify,
        verifyDummy,
      },
    );

    expect(result).toBeNull();
    expect(verifyDummy).toHaveBeenCalledOnce();
    expect(verify).not.toHaveBeenCalled();
  });

  it("unknown-user and wrong-password are INDISTINGUISHABLE to the caller", async () => {
    const verify = vi.fn(async () => false);
    const verifyDummy = vi.fn(async () => false as const);

    const unknown = await authenticate(
      { username: "ghost", password: "x", tenantId: "t1" },
      { prisma: reader(null), verify, verifyDummy },
    );
    const wrongPw = await authenticate(
      { username: "admin", password: "x", tenantId: "t1" },
      { prisma: reader({ username: "admin", tenantId: "t1" }), verify, verifyDummy },
    );

    // Same sentinel result → the route has a single generic failure branch.
    expect(unknown).toBe(wrongPw);
    expect(unknown).toBeNull();
    // Both branches spend exactly one verification (real or decoy).
    expect(verify.mock.calls.length + verifyDummy.mock.calls.length).toBe(2);
  });

  it("scopes the lookup to the given tenant (SuperAdmin uses tenantId=null)", async () => {
    const findFirst = vi.fn(async () => null);
    await authenticate(
      { username: "root", password: "x", tenantId: null },
      { prisma: { user: { findFirst } }, verify: async () => true, verifyDummy: async () => false as const },
    );
    expect(findFirst).toHaveBeenCalledWith({
      where: { username: "root", tenantId: null },
    });
  });
});
