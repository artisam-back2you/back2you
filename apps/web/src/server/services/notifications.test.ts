import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import { dispatchOne, notifyClaimStatusChange } from "./notifications";

/**
 * Notification dispatcher (issue #13): channel routing, the email seam, opt-out,
 * and PII-free payloads. Delivery is best-effort — nothing here throws.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

function fakeWithClaimant(over: Partial<Row> = {}) {
  const fake = makeFakePrisma({});
  fake.user.rows.push({
    id: "guest1", tenantId: "A", email: "jane@example.com", notificationOptOut: false, ...over,
  });
  return fake;
}

describe("notifyClaimStatusChange", () => {
  it("records EMAIL only (guest has no inbox), sends the email, and stores a PII-free payload", async () => {
    const fake = fakeWithClaimant();
    const sendEmail = vi.fn<(msg: { to: string; subject: string; text: string }) => Promise<void>>();
    await notifyClaimStatusChange(
      { claimantUserId: "guest1", itemCategory: "wallet", referenceCode: "CLM-1", status: "APPROVED" },
      { prisma: asPrisma(fake), sendEmail },
    );

    // Claimant is a login-less guest — EMAIL only, no dead IN_APP row (review #33 minor 2).
    expect(fake.notification.rows.map((r) => r.channel)).toEqual(["EMAIL"]);
    expect(sendEmail).toHaveBeenCalledOnce();
    const msg = sendEmail.mock.calls[0]![0];
    expect(msg.to).toBe("jane@example.com");
    expect(msg.text).toMatch(/approved/i);
    // dispatched rows are marked sent
    expect(fake.notification.rows.every((r) => r.sentAt)).toBe(true);
    // payload carries only safe fields
    const payload = fake.notification.rows[0]!.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["itemCategory", "referenceCode", "status"]);
  });

  it("honors opt-out: records nothing and sends no email (guest has no in-app inbox)", async () => {
    const fake = fakeWithClaimant({ notificationOptOut: true });
    const sendEmail = vi.fn(async () => {});
    await notifyClaimStatusChange(
      { claimantUserId: "guest1", itemCategory: "bag", referenceCode: "CLM-2", status: "REJECTED" },
      { prisma: asPrisma(fake), sendEmail },
    );
    // EMAIL is the only channel and it's an outbound one → opt-out drops it entirely.
    expect(fake.notification.rows).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("skips the send when the stored contact isn't email-shaped (review #33 minor 1)", async () => {
    const fake = fakeWithClaimant({ email: "not-an-email" });
    const sendEmail = vi.fn(async () => {});
    await notifyClaimStatusChange(
      { claimantUserId: "guest1", itemCategory: "phone", referenceCode: "CLM-4", status: "APPROVED" },
      { prisma: asPrisma(fake), sendEmail },
    );
    // No send is attempted to a non-address; the row is terminal (a bad address
    // won't fix itself on retry), so it's marked sent rather than left pending.
    expect(sendEmail).not.toHaveBeenCalled();
    expect(fake.notification.rows.map((r) => r.channel)).toEqual(["EMAIL"]);
    expect(fake.notification.rows.every((r) => r.sentAt)).toBe(true);
  });

  it("never throws when the email transport fails (best-effort)", async () => {
    const fake = fakeWithClaimant();
    const sendEmail = vi.fn(async () => {
      throw new Error("smtp down");
    });
    await expect(
      notifyClaimStatusChange(
        { claimantUserId: "guest1", itemCategory: "bag", referenceCode: "CLM-3", status: "VERIFIED" },
        { prisma: asPrisma(fake), sendEmail },
      ),
    ).resolves.toBeUndefined();
    // the failed email row is recorded but stays unsent (sentAt null → retryable)
    expect(fake.notification.rows.some((r) => r.channel === "EMAIL" && !r.sentAt)).toBe(true);
  });
});

describe("dispatchOne — stub channels", () => {
  it("marks a PUSH notification sent without a real provider", async () => {
    const fake = makeFakePrisma({});
    fake.notification.rows.push({ id: "p1", tenantId: "A", userId: "u", channel: "PUSH", type: "tracker.linked", payload: {}, sentAt: null, createdAt: new Date() });
    await dispatchOne(
      { id: "p1", userId: "u", tenantId: "A", type: "tracker.linked", channel: "PUSH", payload: {} },
      { prisma: asPrisma(fake) },
    );
    expect(fake.notification.rows.find((r) => r.id === "p1")!.sentAt).not.toBeNull();
  });
});
