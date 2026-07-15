import { describe, expect, it } from "vitest";

import { Role } from "@/generated/prisma/enums";

import {
  hashSessionToken,
  resolveCurrentUser,
  type SessionReader,
} from "./context";

/**
 * Session resolution (SPEC §9). Proves fail-closed behaviour on every anomaly
 * and correct projection of `{ userId, role, tenantId }` — all without a real
 * cookie or database (pure dependency injection).
 */

type SessionRow = Awaited<ReturnType<SessionReader["session"]["findUnique"]>>;

function reader(row: SessionRow): SessionReader {
  return {
    session: {
      findUnique: async ({ where }) =>
        row && row.id === where.id ? row : null,
    },
  };
}

const future = new Date(Date.now() + 60_000);
const past = new Date(Date.now() - 60_000);

const activeUser = {
  id: "u1",
  role: Role.STAFF,
  tenantId: "t1",
  isActive: true,
};

describe("resolveCurrentUser()", () => {
  it("resolves a valid session to the trusted identity", async () => {
    const token = "opaque-token";
    const row = { id: hashSessionToken(token), expiresAt: future, user: activeUser };
    const user = await resolveCurrentUser({
      getToken: () => token,
      prisma: reader(row),
    });
    expect(user).toEqual({ userId: "u1", role: Role.STAFF, tenantId: "t1" });
  });

  it("returns null when there is no token (fail closed)", async () => {
    const user = await resolveCurrentUser({
      getToken: () => null,
      prisma: reader(null),
    });
    expect(user).toBeNull();
  });

  it("returns null for an unknown session", async () => {
    const user = await resolveCurrentUser({
      getToken: () => "nope",
      prisma: reader(null),
    });
    expect(user).toBeNull();
  });

  it("returns null for an expired session", async () => {
    const token = "t";
    const row = { id: hashSessionToken(token), expiresAt: past, user: activeUser };
    const user = await resolveCurrentUser({
      getToken: () => token,
      prisma: reader(row),
    });
    expect(user).toBeNull();
  });

  it("returns null for a deactivated user", async () => {
    const token = "t";
    const row = {
      id: hashSessionToken(token),
      expiresAt: future,
      user: { ...activeUser, isActive: false },
    };
    const user = await resolveCurrentUser({
      getToken: () => token,
      prisma: reader(row),
    });
    expect(user).toBeNull();
  });

  it("stores only the hash of the token (never the token itself)", () => {
    const hash = hashSessionToken("secret-token");
    expect(hash).not.toContain("secret-token");
    expect(hash).toHaveLength(64); // sha256 hex
    expect(hashSessionToken("secret-token")).toBe(hash); // deterministic
  });
});
