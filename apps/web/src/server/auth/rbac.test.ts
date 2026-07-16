import { describe, expect, it } from "vitest";

import { Role } from "@/generated/prisma/enums";

import { ALL_ACTIONS, can, isSuperAdmin, type Action } from "./rbac";
import type { AuthUser } from "./context";

/**
 * RBAC policy conformance to SPEC §2.
 *
 * The expected matrix below is transcribed INDEPENDENTLY from SPEC §2 (and the
 * §10 sub-actions) — it is NOT derived from the implementation. If `can()` and
 * the SPEC ever diverge, this table fails.
 */

const A = true;
const _ = false;

// Columns: SUPER_ADMIN, ADMIN, STAFF, DEFAULT
const EXPECTED: Record<Action, [boolean, boolean, boolean, boolean]> = {
  "tenant:crud": [A, _, _, _],
  "user:manage": [A, A, _, _],
  "branding:edit": [A, A, _, _],
  "item:create": [A, A, A, _],
  "item:update": [A, A, A, _],
  "item:read": [A, A, A, _],
  "item:delete": [A, A, _, _],
  "photo:upload": [A, A, A, _],
  "location:manage": [A, A, A, _],
  "claim:process": [A, A, A, _],
  "tracker:issue": [A, A, _, _],
  "tracker:register": [A, A, A, A],
  "tracker:link": [A, A, A, _],
  search: [A, A, A, A],
  "claim:initiate": [A, A, A, A],
  "reports:view": [A, A, A, _],
  "audit:read": [A, A, _, _],
};

const USERS: Record<number, AuthUser> = {
  0: { userId: "sa", role: Role.SUPER_ADMIN, tenantId: null },
  1: { userId: "ad", role: Role.ADMIN, tenantId: "t1" },
  2: { userId: "st", role: Role.STAFF, tenantId: "t1" },
  3: { userId: "de", role: Role.DEFAULT, tenantId: "t1" },
};

describe("can() — SPEC §2 permission matrix", () => {
  it("covers every action in the matrix (no gaps)", () => {
    expect(new Set(ALL_ACTIONS)).toEqual(new Set(Object.keys(EXPECTED)));
  });

  for (const action of Object.keys(EXPECTED) as Action[]) {
    for (let col = 0; col < 4; col++) {
      const user = USERS[col]!;
      const expected = EXPECTED[action][col];
      it(`${user.role} ${expected ? "may" : "may NOT"} ${action}`, () => {
        expect(can(user, action)).toBe(expected);
      });
    }
  }
});

describe("can() — tenant boundary (defense in depth)", () => {
  const adminT1 = USERS[1]!;
  const superAdmin = USERS[0]!;

  it("permits a tenant user acting on a resource in their own tenant", () => {
    expect(can(adminT1, "item:update", { tenantId: "t1" })).toBe(true);
  });

  it("denies a tenant user acting on another tenant's resource", () => {
    expect(can(adminT1, "item:update", { tenantId: "t2" })).toBe(false);
  });

  it("permits SuperAdmin to act across any tenant", () => {
    expect(can(superAdmin, "item:update", { tenantId: "t2" })).toBe(true);
  });

  it("still enforces role capability even for own-tenant resources", () => {
    const staff = USERS[2]!;
    expect(can(staff, "tenant:crud", { tenantId: "t1" })).toBe(false);
  });
});

describe("isSuperAdmin()", () => {
  it("is true only for SUPER_ADMIN", () => {
    expect(isSuperAdmin(USERS[0]!)).toBe(true);
    expect(isSuperAdmin(USERS[1]!)).toBe(false);
    expect(isSuperAdmin(USERS[2]!)).toBe(false);
    expect(isSuperAdmin(USERS[3]!)).toBe(false);
  });
});
