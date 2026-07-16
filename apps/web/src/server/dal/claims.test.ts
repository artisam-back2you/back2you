import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { __clearTestCurrentUser } from "@/server/auth/context";
import { maskReference } from "@/lib/search";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import {
  getClaimByReference,
  initiateClaim,
  listClaims,
  processClaim,
} from "./claims";

/**
 * Claims DAL acceptance (issue #11): public initiation (ref→item, reserve, guest
 * claimant), the staff state machine + transactional item coupling, RBAC, and the
 * masked confirmation.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };
const defaultA: AuthUser = { userId: "u", role: Role.DEFAULT, tenantId: "A" };

function availableItem(id = "item1", extra: Partial<Row> = {}): Row {
  return { id, tenantId: "A", name: "Leather wallet", category: "wallet", status: "AVAILABLE", ...extra };
}

function seededClaim(status: string, extra: Partial<Row> = {}): Row {
  return {
    id: "c1",
    tenantId: "A",
    itemId: "item1",
    claimantId: "guest1",
    referenceCode: "CLM-AAAA-BBBB",
    status,
    createdAt: new Date(),
    expiresAt: new Date(),
    item: { name: "Leather wallet", category: "wallet" },
    claimant: { name: "Jane Doe", email: "jane@example.com", phone: null },
    ...extra,
  };
}

afterEach(() => __clearTestCurrentUser());

describe("initiateClaim (public)", () => {
  it("resolves the masked ref, reserves the item, creates an INITIATED claim + guest", async () => {
    const fake = makeFakePrisma({ items: [availableItem()] });
    fake.tenant.rows.push({ id: "A", slug: "demo", settings: {} });

    const result = await initiateClaim(
      {
        tenantId: "A",
        itemRef: maskReference("item1"),
        claimantName: "Jane Doe",
        claimantContact: "jane@example.com",
      },
      { prisma: asPrisma(fake) },
    );

    expect(result.referenceCode).toMatch(/^CLM-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(fake.item.rows[0]!.status).toBe("PENDING_CLAIM"); // reserved
    expect(fake.claim.rows).toHaveLength(1);
    expect(fake.claim.rows[0]!.status).toBe("INITIATED");
    // guest claimant carries the contact, can't log in
    const guest = fake.user.rows.find((u) => u.email === "jane@example.com");
    expect(guest).toBeTruthy();
    expect(guest!.role).toBe("DEFAULT");
    expect(guest!.passwordHash).not.toBe("jane@example.com");
    expect(fake.auditLog.create).toHaveBeenCalled();
  });

  it("rejects an unknown / unavailable item ref (NotFoundError)", async () => {
    const fake = makeFakePrisma({ items: [availableItem("item1", { status: "PENDING_CLAIM" })] });
    await expect(
      initiateClaim(
        { tenantId: "A", itemRef: maskReference("item1"), claimantName: "J", claimantContact: "j@x.co" },
        { prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is atomic: if the reserve flips 0 rows (race), it Conflicts and no claim is left", async () => {
    const fake = makeFakePrisma({ items: [availableItem()] });
    fake.item.updateMany.mockResolvedValueOnce({ count: 0 }); // simulate lost race
    await expect(
      initiateClaim(
        { tenantId: "A", itemRef: maskReference("item1"), claimantName: "J", claimantContact: "j@x.co" },
        { prisma: asPrisma(fake) },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.claim.rows).toHaveLength(0);
  });

  it("requires a name and contact", async () => {
    const fake = makeFakePrisma({ items: [availableItem()] });
    await expect(
      initiateClaim(
        { tenantId: "A", itemRef: maskReference("item1"), claimantName: "", claimantContact: "j@x.co" },
        { prisma: asPrisma(fake) },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("processClaim (staff state machine + item coupling)", () => {
  it("verify: INITIATED→VERIFIED, item stays reserved", async () => {
    const fake = makeFakePrisma({ items: [availableItem("item1", { status: "PENDING_CLAIM" })] });
    fake.claim.rows.push(seededClaim("INITIATED"));
    const r = await processClaim("c1", "verify", {}, { user: staffA, prisma: asPrisma(fake) });
    expect(r.status).toBe("VERIFIED");
    expect(fake.item.rows[0]!.status).toBe("PENDING_CLAIM");
    expect(fake.auditLog.create).toHaveBeenCalled();
  });

  it("collect: APPROVED→COLLECTED returns the item (PENDING_CLAIM→RETURNED)", async () => {
    const fake = makeFakePrisma({ items: [availableItem("item1", { status: "PENDING_CLAIM" })] });
    fake.claim.rows.push(seededClaim("APPROVED"));
    const r = await processClaim("c1", "collect", {}, { user: staffA, prisma: asPrisma(fake) });
    expect(r.status).toBe("COLLECTED");
    expect(fake.item.rows[0]!.status).toBe("RETURNED");
  });

  it("reject: releases the item back to AVAILABLE", async () => {
    const fake = makeFakePrisma({ items: [availableItem("item1", { status: "PENDING_CLAIM" })] });
    fake.claim.rows.push(seededClaim("INITIATED"));
    await processClaim("c1", "reject", { notes: "no proof" }, { user: staffA, prisma: asPrisma(fake) });
    expect(fake.item.rows[0]!.status).toBe("AVAILABLE");
    expect(fake.claim.rows[0]!.status).toBe("REJECTED");
  });

  it("rejects an illegal transition (collect from INITIATED → ConflictError)", async () => {
    const fake = makeFakePrisma({ items: [availableItem("item1", { status: "PENDING_CLAIM" })] });
    fake.claim.rows.push(seededClaim("INITIATED"));
    await expect(
      processClaim("c1", "collect", {}, { user: staffA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.claim.rows[0]!.status).toBe("INITIATED"); // unchanged
  });

  it("DENIES a non-staff caller (ForbiddenError)", async () => {
    const fake = makeFakePrisma({});
    fake.claim.rows.push(seededClaim("INITIATED"));
    await expect(
      processClaim("c1", "verify", {}, { user: defaultA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("listClaims (staff)", () => {
  it("returns the tenant's claims for staff", async () => {
    const fake = makeFakePrisma({});
    fake.claim.rows.push(seededClaim("INITIATED"));
    const rows = await listClaims({}, { user: staffA, prisma: asPrisma(fake) });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.claimantContact).toBe("jane@example.com"); // staff broker contact
  });

  it("denies a non-staff caller", async () => {
    const fake = makeFakePrisma({});
    await expect(
      listClaims({}, { user: defaultA, prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("getClaimByReference (public masked confirmation)", () => {
  it("returns collection info WITHOUT any finder identity", async () => {
    const fake = makeFakePrisma({});
    fake.tenant.rows.push({ id: "A", slug: "demo", settings: { officeHours: "Daily 10–4" } });
    fake.claim.rows.push(
      seededClaim("APPROVED", {
        item: {
          category: "wallet",
          foundAt: new Date("2026-07-15T00:00:00Z"),
          location: { name: "Front Desk", building: "Main", room: "101", latitude: 1, longitude: 2 },
        },
        claimant: { name: "Jane Doe" },
      }),
    );

    const c = await getClaimByReference("A", "CLM-AAAA-BBBB", { prisma: asPrisma(fake) });
    expect(c.referenceCode).toBe("CLM-AAAA-BBBB");
    expect(c.status).toBe("APPROVED");
    expect(c.category).toBe("wallet");
    expect(c.location?.name).toBe("Front Desk");
    expect(c.officeHours).toBe("Daily 10–4");
    expect(c.claimantFirstName).toBe("Jane");
    // Privacy: the confirmation never carries finder identity/contact fields.
    const asObj = c as unknown as Record<string, unknown>;
    for (const k of ["finder", "loggedBy", "finderContact", "claimantContact"]) {
      expect(k in asObj).toBe(false);
    }
  });

  it("404s an unknown reference", async () => {
    const fake = makeFakePrisma({});
    await expect(
      getClaimByReference("A", "CLM-NOPE", { prisma: asPrisma(fake) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
