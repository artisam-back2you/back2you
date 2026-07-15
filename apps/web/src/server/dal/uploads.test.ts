import { describe, expect, it } from "vitest";

import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";

import { ForbiddenError, TenantScopeError } from "./errors";
import { presignItemPhotoUpload } from "./uploads";

/**
 * Presign is authorized THROUGH the DAL: Staff+ only, tenant derived from the
 * session (never the client), key random. `getSignedUrl` signs locally, so this
 * exercises the real signing path without any network.
 */
const staffA: AuthUser = { userId: "s-a", role: Role.STAFF, tenantId: "A" };
const defaultA: AuthUser = { userId: "u-a", role: Role.DEFAULT, tenantId: "A" };
const superAdmin: AuthUser = {
  userId: "root",
  role: Role.SUPER_ADMIN,
  tenantId: null,
};

describe("presignItemPhotoUpload", () => {
  it("returns a presigned PUT for Staff, scoped to the session tenant", async () => {
    const result = await presignItemPhotoUpload(
      { contentType: "image/jpeg", size: 1234 },
      { user: staffA },
    );
    expect(result.key).toMatch(
      /^tenants\/A\/items\/[0-9a-f-]{36}\.jpg$/,
    );
    // The presigned URL points at the tenant-scoped, path-style object.
    expect(result.url).toContain("/back2you/tenants/A/items/");
    expect(result.headers["Content-Type"]).toBe("image/jpeg");
    expect(result.url.startsWith("http")).toBe(true);
  });

  it("mints a fresh random key each call", async () => {
    const a = await presignItemPhotoUpload(
      { contentType: "image/png", size: 10 },
      { user: staffA },
    );
    const b = await presignItemPhotoUpload(
      { contentType: "image/png", size: 10 },
      { user: staffA },
    );
    expect(a.key).not.toBe(b.key);
  });

  it("denies a non-Staff (DEFAULT) caller via the DAL (abuse case)", async () => {
    await expect(
      presignItemPhotoUpload(
        { contentType: "image/png", size: 10 },
        { user: defaultA },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuses to mint an unscoped key for the tenant-less SuperAdmin", async () => {
    // SuperAdmin passes the RBAC matrix for photo:upload but has no concrete
    // tenant, so a scoped key can't be built — fail closed (TenantScopeError).
    await expect(
      presignItemPhotoUpload(
        { contentType: "image/png", size: 10 },
        { user: superAdmin },
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });
});
