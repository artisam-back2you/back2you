import "server-only";

import type { NotifChannel } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";

import { isExternalChannel } from "@/lib/notifications";

import { requireContext, type DalDeps } from "./context";
import { prisma as realPrisma } from "@/server/db";

/**
 * Notifications DAL (SPEC §5.2, §7, §11; issue #13).
 *
 * Two surfaces:
 *   - SYSTEM `createNotifications` — the dispatcher fans a notification out to
 *     channels for a target user. Keyed by user id (a background/service concern,
 *     like `admin`/`embeddings`), so it uses Prisma directly and pins the row to
 *     the TARGET user's own tenant. Honors the user's outbound opt-out (SPEC §7):
 *     an opted-out user still gets IN_APP records but no external channels.
 *   - USER `listMyNotifications` / `markNotificationRead` / `markAllRead` /
 *     `unreadNotificationCount` — the authenticated recipient reads/updates THEIR
 *     OWN notifications (self-scoped via the session; you can only ever touch
 *     rows where `userId = you`).
 */

export interface CreateNotificationInput {
  userId: string;
  type: string;
  channels: NotifChannel[];
  /** MUST be PII-free (AGENT.md §7) — see `@/lib/notifications` payload types. */
  payload: Record<string, unknown>;
}

export interface CreatedNotification {
  id: string;
  userId: string;
  tenantId: string;
  type: string;
  channel: NotifChannel;
  payload: Record<string, unknown>;
}

export type NotificationDeps = DalDeps;

/**
 * Create one Notification row per requested channel for `userId`, pinned to that
 * user's tenant. Opted-out users keep IN_APP only. Returns the rows so the
 * dispatcher can deliver the external ones.
 */
export async function createNotifications(
  input: CreateNotificationInput,
  deps: NotificationDeps = {},
): Promise<CreatedNotification[]> {
  const db = deps.prisma ?? realPrisma;

  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: { id: true, tenantId: true, notificationOptOut: true },
  });
  if (!user || !user.tenantId) return []; // unknown user or global SuperAdmin: skip

  const channels = user.notificationOptOut
    ? input.channels.filter((c) => !isExternalChannel(c))
    : input.channels;
  if (channels.length === 0) return [];

  const created: CreatedNotification[] = [];
  for (const channel of channels) {
    const row = (await db.notification.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        type: input.type,
        channel,
        payload: input.payload as Prisma.InputJsonValue,
      },
      select: { id: true, userId: true, tenantId: true, type: true, channel: true, payload: true },
    })) as CreatedNotification;
    created.push(row);
  }
  return created;
}

export interface NotificationRow {
  id: string;
  type: string;
  channel: NotifChannel;
  payload: Record<string, unknown>;
  readAt: Date | null;
  createdAt: Date;
}

/** The caller's OWN in-app notifications (newest first). Self-scoped. */
export async function listMyNotifications(
  input: { take?: number } = {},
  deps?: DalDeps,
): Promise<NotificationRow[]> {
  const ctx = await requireContext(deps);
  const take = Math.min(Math.max(input.take ?? 30, 1), 100);
  const rows = await ctx.prisma.notification.findMany({
    where: { userId: ctx.user.userId, channel: "IN_APP" },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, type: true, channel: true, payload: true, readAt: true, createdAt: true },
  });
  return rows as NotificationRow[];
}

/** Count the caller's unread in-app notifications. */
export async function unreadNotificationCount(deps?: DalDeps): Promise<number> {
  const ctx = await requireContext(deps);
  return ctx.prisma.notification.count({
    where: { userId: ctx.user.userId, channel: "IN_APP", readAt: null },
  });
}

/** Mark ONE of the caller's own notifications read (no-op if not theirs). */
export async function markNotificationRead(id: string, deps?: DalDeps): Promise<void> {
  const ctx = await requireContext(deps);
  await ctx.prisma.notification.updateMany({
    where: { id, userId: ctx.user.userId, readAt: null },
    data: { readAt: new Date() },
  });
}

/** Mark all of the caller's own in-app notifications read. */
export async function markAllNotificationsRead(deps?: DalDeps): Promise<number> {
  const ctx = await requireContext(deps);
  const r = await ctx.prisma.notification.updateMany({
    where: { userId: ctx.user.userId, channel: "IN_APP", readAt: null },
    data: { readAt: new Date() },
  });
  return r.count;
}
