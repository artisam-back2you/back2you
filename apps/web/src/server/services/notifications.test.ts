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
  it("records IN_APP + EMAIL, sends the email, and stores a PII-free payload", async () => {
    const fake = fakeWithClaimant();
    const sendEmail = vi.fn(async () => {});
    await notifyClaimStatusChange(
      { claimantUserId: "guest1", itemCategory: "wallet", referenceCode: "CLM-1", status: "APPROVED" },
      { prisma: asPrisma(fake), sendEmail },
    );

    expect(fake.notification.rows.map((r) => r.channel).sort()).toEqual(["EMAIL", "IN_APP"]);
    expect(sendEmail).toHaveBeenCalledOnce();
    const msg = sendEmail.mock.calls[0]![0] as { to: string; subject: string; text: string };
    expect(msg.to).toBe("jane@example.com");
    expect(msg.text).toMatch(/approved/i);
    // dispatched rows are marked sent
    expect(fake.notification.rows.every((r) => r.sentAt)).toBe(true);
    // payload carries only safe fields
    const payload = fake.notification.rows[0]!.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["itemCategory", "referenceCode", "status"]);
  });

  it("honors opt-out: only IN_APP, no email sent", async () => {
    const fake = fakeWithClaimant({ notificationOptOut: true });
    const sendEmail = vi.fn(async () => {});
    await notifyClaimStatusChange(
      { claimantUserId: "guest1", itemCategory: "bag", referenceCode: "CLM-2", status: "REJECTED" },
      { prisma: asPrisma(fake), sendEmail },
    );
    expect(fake.notification.rows.map((r) => r.channel)).toEqual(["IN_APP"]);
    expect(sendEmail).not.toHaveBeenCalled();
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
    // in-app still recorded; the failed email row stays unsent (retryable)
    expect(fake.notification.rows.some((r) => r.channel === "IN_APP" && r.sentAt)).toBe(true);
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
