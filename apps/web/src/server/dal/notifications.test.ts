import { afterEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import type { AuthUser } from "@/server/auth/context";
import { __clearTestCurrentUser } from "@/server/auth/context";
import { makeFakePrisma, type Row } from "@/test-support/fake-prisma";

import {
  createNotifications,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from "./notifications";

/**
 * Notifications DAL (issue #13): channel fan-out, opt-out honored, and the
 * self-scoped read/mark surface.
 */

const asPrisma = (f: unknown) => f as unknown as PrismaClient;
const staffA: AuthUser = { userId: "staff-a", role: Role.STAFF, tenantId: "A" };

afterEach(() => __clearTestCurrentUser());

function withUser(over: Partial<Row> = {}): ReturnType<typeof makeFakePrisma> {
  const fake = makeFakePrisma({});
  fake.user.rows.push({ id: "staff-a", tenantId: "A", notificationOptOut: false, email: "s@a.co", ...over });
  return fake;
}

describe("createNotifications — fan-out + opt-out", () => {
  it("creates one row per channel, pinned to the target user's tenant", async () => {
    const fake = withUser();
    const rows = await createNotifications(
      { userId: "staff-a", type: "claim.new", channels: ["IN_APP", "EMAIL"], payload: { referenceCode: "CLM-1" } },
      { prisma: asPrisma(fake) },
    );
    expect(rows).toHaveLength(2);
    expect(fake.notification.rows).toHaveLength(2);
    expect(fake.notification.rows.every((r) => r.tenantId === "A")).toBe(true);
  });

  it("honors opt-out: keeps IN_APP, drops external channels", async () => {
    const fake = withUser({ notificationOptOut: true });
    const rows = await createNotifications(
      { userId: "staff-a", type: "claim.status", channels: ["IN_APP", "EMAIL", "PUSH"], payload: {} },
      { prisma: asPrisma(fake) },
    );
    expect(rows.map((r) => r.channel)).toEqual(["IN_APP"]);
  });

  it("skips an unknown user / global SuperAdmin (no tenant)", async () => {
    const fake = makeFakePrisma({});
    const rows = await createNotifications(
      { userId: "ghost", type: "x", channels: ["IN_APP"], payload: {} },
      { prisma: asPrisma(fake) },
    );
    expect(rows).toEqual([]);
  });
});

describe("self-scoped read/mark", () => {
  function seedInApp(fake: ReturnType<typeof makeFakePrisma>, id: string, readAt: Date | null) {
    fake.notification.rows.push({
      id, tenantId: "A", userId: "staff-a", type: "claim.new", channel: "IN_APP",
      payload: { referenceCode: "CLM-1", itemCategory: "bag" }, readAt, createdAt: new Date(),
    });
  }

  it("lists only the caller's in-app notifications and counts unread", async () => {
    const fake = withUser();
    seedInApp(fake, "n1", null);
    seedInApp(fake, "n2", new Date());
    // another user's notification must not appear
    fake.notification.rows.push({ id: "n3", tenantId: "A", userId: "other", channel: "IN_APP", type: "x", payload: {}, readAt: null, createdAt: new Date() });

    const rows = await listMyNotifications({}, { user: staffA, prisma: asPrisma(fake) });
    expect(rows.map((r) => r.id).sort()).toEqual(["n1", "n2"]);
    expect(await unreadNotificationCount({ user: staffA, prisma: asPrisma(fake) })).toBe(1);
  });

  it("marks one read, then all read", async () => {
    const fake = withUser();
    seedInApp(fake, "n1", null);
    seedInApp(fake, "n2", null);

    await markNotificationRead("n1", { user: staffA, prisma: asPrisma(fake) });
    expect(fake.notification.rows.find((r) => r.id === "n1")!.readAt).not.toBeNull();
    expect(await unreadNotificationCount({ user: staffA, prisma: asPrisma(fake) })).toBe(1);

    const n = await markAllNotificationsRead({ user: staffA, prisma: asPrisma(fake) });
    expect(n).toBe(1);
    expect(await unreadNotificationCount({ user: staffA, prisma: asPrisma(fake) })).toBe(0);
  });
});
