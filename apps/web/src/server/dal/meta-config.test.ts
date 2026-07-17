import { describe, expect, it } from "vitest";

import { Role } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthUser } from "@/server/auth/context";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { getMyMetaConfig, updateMyMetaConfig } from "./meta-config";

const asPrisma = (f: ReturnType<typeof makeFakePrisma>) => f as unknown as PrismaClient;

const adminA: AuthUser = { userId: "a", role: Role.ADMIN, tenantId: "A" };
const staffA: AuthUser = { userId: "s", role: Role.STAFF, tenantId: "A" };
const superAdmin: AuthUser = { userId: "root", role: Role.SUPER_ADMIN, tenantId: null };

function seed() {
  const fake = makeFakePrisma();
  fake.tenant.rows.push({
    id: "A",
    slug: "a",
    disabledAt: null,
    // Existing settings we must NOT clobber, plus a pre-existing encrypted token.
    settings: { matching: { minSimilarity: 0.3 }, meta: { encryptedPageToken: "ENC" } },
  } as never);
  return fake;
}

describe("getMyMetaConfig", () => {
  it("returns the non-secret view for an Admin — never a token", async () => {
    const fake = seed();
    const view = await getMyMetaConfig({ user: adminA, prisma: asPrisma(fake) });
    expect(view).toEqual({ pageId: null, phoneNumberId: null, hasPageToken: true, hasWaToken: false });
    expect(view).not.toHaveProperty("pageToken");
    expect(JSON.stringify(view)).not.toContain("ENC");
  });
  it("denies Staff (branding:edit is Admin+)", async () => {
    const fake = seed();
    await expect(getMyMetaConfig({ user: staffA, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("bounces a null-tenant SuperAdmin (no own tenant)", async () => {
    const fake = seed();
    await expect(getMyMetaConfig({ user: superAdmin, prisma: asPrisma(fake) })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("updateMyMetaConfig", () => {
  it("updates routing ids, preserves other settings keys, and audits", async () => {
    const fake = seed();
    const view = await updateMyMetaConfig("A", { pageId: "12345", phoneNumberId: "67890" }, { user: adminA, prisma: asPrisma(fake) });
    expect(view).toMatchObject({ pageId: "12345", phoneNumberId: "67890", hasPageToken: true });
    const settings = (fake.tenant.rows[0] as unknown as { settings: Record<string, unknown> }).settings;
    // Other settings keys survive the merge.
    expect(settings.matching).toEqual({ minSimilarity: 0.3 });
    expect((settings.meta as Record<string, unknown>).pageId).toBe("12345");
    expect(fake.auditLog.rows.some((r) => (r as unknown as { action: string }).action === "tenant.meta.update")).toBe(true);
  });

  it("rejects setting a token when encryption is not configured", async () => {
    const fake = seed();
    // No TOKEN_ENCRYPTION_KEY in the test env → cannot encrypt.
    await expect(
      updateMyMetaConfig("A", { pageToken: "secret-token" }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("treats a foreign path id as not found (no cross-tenant write)", async () => {
    const fake = seed();
    await expect(
      updateMyMetaConfig("OTHER", { pageId: "1" }, { user: adminA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("denies Staff", async () => {
    const fake = seed();
    await expect(
      updateMyMetaConfig("A", { pageId: "1" }, { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("clears a field with null", async () => {
    const fake = seed();
    await updateMyMetaConfig("A", { pageToken: null }, { user: adminA, prisma: asPrisma(fake) });
    const meta = ((fake.tenant.rows[0] as unknown as { settings: Record<string, unknown> }).settings.meta) as Record<string, unknown>;
    expect(meta.encryptedPageToken).toBeUndefined();
  });
});
