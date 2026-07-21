import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { dispatchOne, type PushSender } from "./notifications";
import { isPushConfigured, pushDataContract } from "./push";

/**
 * Real PUSH channel (issue #51): flag-gated FCM sender + `dispatchOne` wiring.
 * The provider call itself is behind the `sendPush` seam (like `sendEmail`);
 * these tests prove the flag/no-op contract, the per-device fan-out, the
 * PII-free string-valued data contract, and best-effort delivery.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;

const pushRow = {
  id: "n1",
  userId: "u1",
  tenantId: "A",
  type: "tracker.linked",
  channel: "PUSH" as const,
  payload: { referenceCode: "TRK-1", itemCategory: "wallet" },
};

function seeded() {
  const fake = makeFakePrisma({});
  fake.notification.rows.push({ ...pushRow, sentAt: null, createdAt: new Date() });
  fake.pushToken.rows.push(
    { id: "pt1", tenantId: "A", userId: "u1", platform: "ANDROID", token: "tok-android" },
    { id: "pt2", tenantId: "A", userId: "u1", platform: "IOS", token: "tok-ios" },
    { id: "pt3", tenantId: "A", userId: "someone-else", platform: "ANDROID", token: "tok-other" },
  );
  return fake;
}

describe("isPushConfigured", () => {
  it("is false when the FCM env vars are unset (the default in tests)", () => {
    expect(isPushConfigured()).toBe(false);
  });
});

describe("pushDataContract", () => {
  it("builds a string-valued (FCM data requirement), PII-free contract", () => {
    const data = pushDataContract(pushRow);
    expect(data).toEqual({
      type: "tracker.linked",
      notificationId: "n1",
      referenceCode: "TRK-1",
      itemCategory: "wallet",
    });
    for (const v of Object.values(data)) expect(typeof v).toBe("string");
  });

  it("stringifies non-string payload values", () => {
    const data = pushDataContract({ ...pushRow, payload: { count: 3 } });
    expect(data.count).toBe("3");
  });
});

describe("dispatchOne — PUSH channel", () => {
  it("sends to EACH of the target user's devices (and nobody else's), then marks sent", async () => {
    const fake = seeded();
    const sendPush = vi.fn<PushSender>(async () => {});
    await dispatchOne(pushRow, { prisma: asPrisma(fake), sendPush });

    expect(sendPush).toHaveBeenCalledTimes(2);
    const tokens = sendPush.mock.calls.map((c) => c[0].token).sort();
    expect(tokens).toEqual(["tok-android", "tok-ios"]);
    // PII-free contract: only reference + category (+ routing fields)
    for (const call of sendPush.mock.calls) {
      expect(Object.keys(call[0].data).sort()).toEqual([
        "itemCategory", "notificationId", "referenceCode", "type",
      ]);
    }
    expect(fake.notification.rows[0]!.sentAt).not.toBeNull();
  });

  it("is a no-op (no throw, marked sent) when push is not configured and no seam is injected", async () => {
    const fake = seeded();
    await expect(dispatchOne(pushRow, { prisma: asPrisma(fake) })).resolves.toBeUndefined();
    expect(fake.notification.rows[0]!.sentAt).not.toBeNull();
  });

  it("never throws when every provider send fails — the row stays unsent (retryable)", async () => {
    const fake = seeded();
    const sendPush = vi.fn<PushSender>(async () => {
      throw new Error("fcm down");
    });
    await expect(dispatchOne(pushRow, { prisma: asPrisma(fake), sendPush })).resolves.toBeUndefined();
    expect(fake.notification.rows[0]!.sentAt).toBeNull();
  });

  it("marks sent when the user simply has no registered devices", async () => {
    const fake = seeded();
    fake.pushToken.rows.length = 0;
    const sendPush = vi.fn<PushSender>(async () => {});
    await dispatchOne(pushRow, { prisma: asPrisma(fake), sendPush });
    expect(sendPush).not.toHaveBeenCalled();
    expect(fake.notification.rows[0]!.sentAt).not.toBeNull();
  });
});
