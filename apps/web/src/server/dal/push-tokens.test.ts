import { describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { ConflictError, TenantScopeError, ValidationError } from "./errors";
import { registerPushToken, revokePushToken } from "./push-tokens";

/**
 * Push-token registry DAL (issue #51): strictly SELF-scoped — a user can only
 * register/revoke their own devices, always inside their own tenant. Exercised
 * against a fake Prisma + injected context (no DB). The token value is a
 * delivery credential and must never land in an audit diff.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const userA: AuthUser = { userId: "user-a", role: Role.DEFAULT, tenantId: "A" };
const superAdmin: AuthUser = { userId: "su", role: Role.SUPER_ADMIN, tenantId: null };

describe("registerPushToken", () => {
  it("registers a device for the caller, pinned to their own tenant, and audits without the token", async () => {
    const fake = makeFakePrisma({});
    const out = await registerPushToken(
      { platform: "ANDROID", token: "fcm-tok-1" },
      { user: userA, prisma: asPrisma(fake) },
    );

    expect(fake.pushToken.rows).toHaveLength(1);
    const row = fake.pushToken.rows[0]!;
    expect(row.tenantId).toBe("A");
    expect(row.userId).toBe("user-a");
    expect(row.platform).toBe("ANDROID");
    expect(out.platform).toBe("ANDROID");
    // the return value never echoes the raw token back
    expect(out).not.toHaveProperty("token");

    // audited — but the token value itself must NOT be recorded anywhere
    expect(fake.auditLog.rows).toHaveLength(1);
    const audit = fake.auditLog.rows[0]!;
    expect(audit.action).toBe("push_token.register");
    expect(JSON.stringify(audit)).not.toContain("fcm-tok-1");
  });

  it("upserts by token: re-registering re-homes the device to the current user", async () => {
    const fake = makeFakePrisma({});
    fake.pushToken.rows.push({
      id: "pt1", tenantId: "A", userId: "other-a", platform: "ANDROID",
      token: "shared-device", createdAt: new Date(), lastSeenAt: new Date(0),
    });
    await registerPushToken(
      { platform: "ANDROID", token: "shared-device" },
      { user: userA, prisma: asPrisma(fake) },
    );
    expect(fake.pushToken.rows).toHaveLength(1);
    const row = fake.pushToken.rows[0]!;
    expect(row.userId).toBe("user-a");
    expect((row.lastSeenAt as Date).getTime()).toBeGreaterThan(0);
  });

  it("maps a cross-tenant token collision (unique violation) to ConflictError", async () => {
    const fake = makeFakePrisma({});
    fake.pushToken.upsert.mockRejectedValueOnce({ code: "P2002" });
    await expect(
      registerPushToken(
        { platform: "IOS", token: "foreign-tenant-token" },
        { user: userA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects invalid input before touching the DB", async () => {
    const fake = makeFakePrisma({});
    await expect(
      registerPushToken(
        { platform: "BLACKBERRY" as never, token: "t" },
        { user: userA, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fake.pushToken.rows).toHaveLength(0);
  });

  it("bounces a SuperAdmin (no own tenant to scope to)", async () => {
    const fake = makeFakePrisma({});
    await expect(
      registerPushToken(
        { platform: "WEB", token: "t" },
        { user: superAdmin, prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });
});

describe("revokePushToken", () => {
  function seeded() {
    const fake = makeFakePrisma({});
    fake.pushToken.rows.push(
      { id: "pt1", tenantId: "A", userId: "user-a", platform: "ANDROID", token: "mine" },
      { id: "pt2", tenantId: "A", userId: "other-a", platform: "ANDROID", token: "theirs" },
      { id: "pt3", tenantId: "B", userId: "user-b", platform: "IOS", token: "foreign" },
    );
    return fake;
  }

  it("revokes the caller's own token", async () => {
    const fake = seeded();
    const out = await revokePushToken({ token: "mine" }, { user: userA, prisma: asPrisma(fake) });
    expect(out.revoked).toBe(true);
    expect(fake.pushToken.rows.map((r) => r.id).sort()).toEqual(["pt2", "pt3"]);
  });

  it("cannot revoke another user's token (same tenant) — untouched, reported not-revoked", async () => {
    const fake = seeded();
    const out = await revokePushToken({ token: "theirs" }, { user: userA, prisma: asPrisma(fake) });
    expect(out.revoked).toBe(false);
    expect(fake.pushToken.rows).toHaveLength(3);
  });

  it("cannot revoke a foreign tenant's token", async () => {
    const fake = seeded();
    const out = await revokePushToken({ token: "foreign" }, { user: userA, prisma: asPrisma(fake) });
    expect(out.revoked).toBe(false);
    expect(fake.pushToken.rows).toHaveLength(3);
  });

  it("audits a successful revoke without the token value, and skips the audit on a no-op", async () => {
    const fake = seeded();
    await revokePushToken({ token: "mine" }, { user: userA, prisma: asPrisma(fake) });
    expect(fake.auditLog.rows).toHaveLength(1);
    expect(fake.auditLog.rows[0]!.action).toBe("push_token.revoke");
    expect(JSON.stringify(fake.auditLog.rows[0])).not.toContain("mine");

    await revokePushToken({ token: "nope" }, { user: userA, prisma: asPrisma(fake) });
    expect(fake.auditLog.rows).toHaveLength(1);
  });
});
