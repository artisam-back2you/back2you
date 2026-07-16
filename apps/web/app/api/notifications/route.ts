import { NextResponse } from "next/server";

import { describeNotification, type NotificationView } from "@/lib/notifications";
import { ok, toErrorResponse } from "@/lib/response";
import {
  listMyNotifications,
  unreadNotificationCount,
} from "@/server/dal/notifications";

/**
 * `GET /api/notifications` — the authenticated caller's own in-app notifications
 * + unread count (for the nav bell). Auth is enforced in the DAL (self-scoped —
 * you only ever see your own rows). Display copy is derived server-side from the
 * PII-free payload.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [rows, unread] = await Promise.all([
      listMyNotifications(),
      unreadNotificationCount(),
    ]);
    const notifications: NotificationView[] = rows.map((r) => {
      const d = describeNotification(r.type, r.payload);
      return {
        id: r.id,
        type: r.type,
        channel: r.channel,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
        title: d.title,
        body: d.body,
        icon: d.icon,
        href: d.href,
      };
    });
    return NextResponse.json(ok(notifications, { unread }));
  } catch (e) {
    const { status, body } = toErrorResponse(e);
    return NextResponse.json(body, { status });
  }
}
