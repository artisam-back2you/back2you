import "server-only";

import nodemailer from "nodemailer";

import { env } from "@/lib/env";
import { emailContent } from "@/lib/notifications";
import { logInfo } from "@/server/services/logger";
import type { PrismaClient } from "@/generated/prisma/client";
import type { NotifChannel, Role } from "@/generated/prisma/enums";
import { prisma as realPrisma } from "@/server/db";
import {
  createNotifications,
  type CreatedNotification,
} from "@/server/dal/notifications";
import {
  isPushConfigured,
  pushDataContract,
  sendFcmPush,
  type PushMessage,
} from "@/server/services/push";

/**
 * Notification dispatcher + channel adapters (SPEC §7, §11; issue #13).
 *
 * `createNotifications` (DAL) records the rows; THIS layer delivers the external
 * ones and marks `sentAt`. Delivery is BEST-EFFORT — a channel failure never
 * propagates to the caller (a claim/tracker action must not fail because an email
 * bounced). Adapters:
 *   - IN_APP    — the row itself is the delivery (mark sent).
 *   - EMAIL     — real, via nodemailer, ONLY when SMTP is configured (Mailpit in
 *                 dev); otherwise a no-op. Uses the PII-safe `emailContent`.
 *   - PUSH      — STUB with a defined payload contract for the Capacitor app
 *                 (#18) to consume; logged + marked sent (no FCM/APNs yet).
 *   - MESSENGER / WHATSAPP — STUB (Meta wiring is #14).
 *
 * The `enqueue*` naming keeps the queue seam: today it dispatches inline; a later
 * change can swap the body for a real BullMQ enqueue without touching callers.
 */

/** Provider seam for one push delivery (FCM in production). */
export type PushSender = (msg: PushMessage) => Promise<void>;

export interface NotifyDeps {
  prisma?: PrismaClient;
  /** Test seam for the email transport. */
  sendEmail?: (msg: { to: string; subject: string; text: string }) => Promise<void>;
  /** Test seam for the push provider. */
  sendPush?: PushSender;
}

// ── high-level notify functions (called from domain flows) ───────────────────

/** Notify a tenant's staff that a new claim was initiated (in-app). */
export async function notifyNewClaim(
  input: { tenantId: string; itemCategory: string; referenceCode: string },
  deps: NotifyDeps = {},
): Promise<void> {
  const db = deps.prisma ?? realPrisma;
  try {
    const staff = await db.user.findMany({
      where: {
        tenantId: input.tenantId,
        isActive: true,
        role: { in: ["ADMIN", "STAFF"] as Role[] },
      },
      select: { id: true },
    });
    for (const s of staff) {
      const rows = await createNotifications(
        {
          userId: s.id,
          type: "claim.new",
          channels: ["IN_APP"],
          payload: { referenceCode: input.referenceCode, itemCategory: input.itemCategory },
        },
        deps,
      );
      await dispatchAll(rows, deps);
    }
  } catch {
    /* best-effort — never break claim creation */
  }
}

/**
 * Notify the claimant that their claim's status changed. EMAIL-only: the
 * claimant is a login-less guest (SPEC §8.1), so an in-app row would never be
 * viewable — a dead row (review #33 minor 2). Delivery is brokered; the finder is
 * never contacted.
 */
export async function notifyClaimStatusChange(
  input: {
    claimantUserId: string;
    itemCategory: string;
    referenceCode: string;
    status: string;
  },
  deps: NotifyDeps = {},
): Promise<void> {
  try {
    const rows = await createNotifications(
      {
        userId: input.claimantUserId,
        type: "claim.status",
        channels: ["EMAIL"],
        payload: {
          referenceCode: input.referenceCode,
          itemCategory: input.itemCategory,
          status: input.status,
        },
      },
      deps,
    );
    await dispatchAll(rows, deps);
  } catch {
    /* best-effort */
  }
}

/** Seam for the Trackers epic (#12): notify a tracker owner of a match. */
export async function notifyTrackerLinked(
  input: { ownerUserId: string; itemCategory: string; trackerCode: string },
  deps: NotifyDeps = {},
): Promise<void> {
  try {
    const rows = await createNotifications(
      {
        userId: input.ownerUserId,
        type: "tracker.linked",
        channels: ["IN_APP", "EMAIL", "PUSH"],
        payload: { trackerCode: input.trackerCode, itemCategory: input.itemCategory },
      },
      deps,
    );
    await dispatchAll(rows, deps);
  } catch {
    /* best-effort */
  }
}

/** Seam for the Report-lost epic (#46): notify a reporter of a likely match. */
export async function notifyLostReportMatch(
  input: { reporterUserId: string; itemCategory: string; referenceCode: string },
  deps: NotifyDeps = {},
): Promise<void> {
  try {
    const rows = await createNotifications(
      {
        userId: input.reporterUserId,
        type: "lost_report.matched",
        channels: ["IN_APP", "EMAIL"],
        // PII-free: only the report's own reference + the found item's category.
        payload: { referenceCode: input.referenceCode, itemCategory: input.itemCategory },
      },
      deps,
    );
    await dispatchAll(rows, deps);
  } catch {
    /* best-effort */
  }
}

// ── dispatch + adapters ──────────────────────────────────────────────────────

async function dispatchAll(rows: CreatedNotification[], deps: NotifyDeps): Promise<void> {
  for (const row of rows) await dispatchOne(row, deps);
}

/** Deliver one recorded notification on its channel + mark sent. Never throws. */
export async function dispatchOne(
  row: CreatedNotification,
  deps: NotifyDeps = {},
): Promise<void> {
  const db = deps.prisma ?? realPrisma;
  try {
    switch (row.channel as NotifChannel) {
      case "IN_APP":
        break; // the row IS the delivery
      case "EMAIL":
        await deliverEmail(db, row, deps);
        break;
      case "PUSH":
        await deliverPush(db, row, deps); // real FCM, flag-gated (#51)
        break;
      case "MESSENGER":
      case "WHATSAPP":
        deliverStub("chat", row); // Meta wiring (#14)
        break;
    }
    await db.notification.updateMany({ where: { id: row.id }, data: { sentAt: new Date() } });
  } catch {
    // leave sentAt null → a later sweep can retry; never surface to the caller
  }
}

async function deliverEmail(
  db: PrismaClient,
  row: CreatedNotification,
  deps: NotifyDeps,
): Promise<void> {
  // Flag: only send when SMTP is configured (Mailpit in dev) — unless a test
  // injects its own transport.
  const configured = Boolean(deps.sendEmail) || Boolean(env.SMTP_HOST && env.SMTP_PORT);
  if (!configured) return;
  const user = await db.user.findUnique({
    where: { id: row.userId },
    select: { email: true },
  });
  // Only attempt a send to a real, email-shaped address (the contact is
  // user-supplied — review #33 minor 1).
  if (!user?.email || !EMAIL_RE.test(user.email)) return;

  const { subject, text } = emailContent(row.type, row.payload);
  const send =
    deps.sendEmail ??
    (async (msg: { to: string; subject: string; text: string }) => {
      // Bounded timeouts so a slow/dead SMTP fails FAST (review #33): nodemailer
      // otherwise waits on the OS TCP timeout (~minutes), which — since dispatch
      // is awaited on the claim request path — would hang the request or trip the
      // platform's function timeout. Failing fast keeps best-effort truly best-
      // effort. (Same coupling we time-boxed for the inline Voyage embed in #30.)
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: false,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 5000,
      });
      await transport.sendMail({ from: "Back2You <noreply@back2you.app>", ...msg });
    });
  await send({ to: user.email, subject, text });
}

/** Basic email shape check — enough to skip obviously non-email `to` values. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Deliver one PUSH notification to every device the target user registered
 * (issue #51). Flag-gated: a no-op unless FCM is configured or a test seam is
 * injected — like the email adapter, an unconfigured channel marks the row
 * sent (terminal) rather than leaving it to retry forever. Opt-out is honored
 * upstream: `createNotifications` never records an external row for an
 * opted-out user. Per-device delivery is attempted independently; only when
 * EVERY device fails does this throw, leaving the row unsent (retryable).
 * The device token is never logged (AGENT.md §9).
 */
async function deliverPush(
  db: PrismaClient,
  row: CreatedNotification,
  deps: NotifyDeps,
): Promise<void> {
  const configured = Boolean(deps.sendPush) || isPushConfigured();
  if (!configured) return;

  const tokens = await db.pushToken.findMany({
    where: { userId: row.userId },
    select: { token: true, platform: true },
  });
  if (tokens.length === 0) return;

  const send = deps.sendPush ?? sendFcmPush;
  const data = pushDataContract(row); // PII-free by construction
  let delivered = 0;
  for (const t of tokens) {
    try {
      await send({ token: t.token, platform: t.platform, data });
      delivered += 1;
    } catch {
      // one dead device must not block the others
    }
  }
  if (delivered === 0) {
    throw new Error("push delivery failed for every registered device");
  }
}

/** Build (and log) the outbound payload contract for a not-yet-wired channel. */
function deliverStub(kind: "chat", row: CreatedNotification): void {
  // The contract the Meta bot (#14) will consume. Safe by construction:
  // `row.payload` is already PII-free.
  const contract = {
    channel: row.channel,
    type: row.type,
    data: row.payload,
    notificationId: row.id,
  };
  logInfo("notifications", `${kind} queued`, { contract });
}
