import "server-only";

import { randomBytes } from "node:crypto";

import type { PrismaClient, Tracker } from "@/generated/prisma/client";
import type { TrackerStatus } from "@/generated/prisma/enums";
import {
  issueBatchSchema,
  linkTrackerSchema,
  registerTrackerSchema,
} from "@/lib/schemas/tracker";
import {
  canApplyAction,
  formatTrackerCode,
  TRACKER_CODE_ALPHABET,
  type TrackerStatusValue,
} from "@/lib/tracker-status";
import { notifyTrackerLinked } from "@/server/services/notifications";

import { requireCan, requireContext, type DalDeps } from "./context";
import { prisma as realPrisma } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Trackers DAL (SPEC §5.2 Tracker/TrackerBatch, §7, §10.5; issue #12).
 *
 * QR ownership pre-tagging. Admins issue batches of codes; an authenticated user
 * registers ownership by scanning; staff link a tracker found on an item, which
 * notifies the owner (in-app + push + email) — with finder↔owner contact fully
 * BROKERED (a finder never sees the owner). Follows the mandatory DAL pattern
 * (AGENT.md §3): context → RBAC → tenant-scoped query → audit. The lifecycle is
 * enforced here from `@/lib/tracker-status` and mirrored by the UI.
 */

const parse = <T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  input: unknown,
): T => {
  const r = schema.safeParse(input);
  if (!r.success || r.data === undefined) throw new ValidationError();
  return r.data;
};

// ── issuance (Admin) ─────────────────────────────────────────────────────────

export interface IssuedBatch {
  batchId: string;
  quantity: number;
  codes: string[];
}

/**
 * Issue a batch of N tracker codes for the caller's tenant. Admin
 * (`tracker:issue`). Each code is cryptographically random and collision-checked
 * GLOBALLY (codes are shared by bare URL, so they must be unique across tenants
 * even though the DB constraint is per-tenant). The batch + its trackers are
 * created in one transaction; the mint is audited.
 */
export async function issueTrackerBatch(
  input: unknown,
  deps?: DalDeps,
): Promise<IssuedBatch> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:issue");
  const tenantId = ctx.tenantId;
  if (!tenantId) throw new ValidationError("Admin must act within a tenant.");

  const { quantity, note } = parse(issueBatchSchema, input);

  // Pre-allocate unique codes up front (each collision-checked globally).
  const codes: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < quantity; i += 1) {
    codes.push(await generateTrackerCode(ctx.prisma, seen));
  }

  const batchId = await ctx.prisma.$transaction(async (tx) => {
    const batch = await tx.trackerBatch.create({
      data: {
        tenantId,
        quantity,
        createdById: ctx.user.userId,
        ...(note ? { note } : {}),
      },
      select: { id: true },
    });
    await tx.tracker.createMany({
      data: codes.map((code) => ({
        tenantId,
        code,
        batchId: batch.id,
        status: "UNREGISTERED" as TrackerStatus,
      })),
    });
    return batch.id;
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tracker.batch.issue",
    entityType: "TrackerBatch",
    entityId: batchId,
    diff: { quantity },
  });

  return { batchId, quantity, codes };
}

// ── listing ──────────────────────────────────────────────────────────────────

/** All trackers for the caller's tenant (Staff+). For the staff management grid. */
export async function listTenantTrackers(deps?: DalDeps): Promise<Tracker[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:link");
  return ctx.scoped().tracker.findMany({
    orderBy: { createdAt: "desc" },
  }) as Promise<Tracker[]>;
}

/** The caller's OWN registered trackers (any authenticated role). */
export async function listMyTrackers(deps?: DalDeps): Promise<Tracker[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:register");
  return ctx.scoped().tracker.findMany({
    where: { ownerId: ctx.user.userId },
    orderBy: { registeredAt: "desc" },
  }) as Promise<Tracker[]>;
}

// ── public resolution (no auth) ──────────────────────────────────────────────

/** The PUBLIC, PII-free view of a tracker — never the owner or item identity. */
export interface PublicTracker {
  code: string;
  status: TrackerStatusValue;
  registered: boolean;
  tenantName: string | null;
}

/**
 * Resolve a tracker by code for the public `/t/{code}` landing. Anonymous, so it
 * reads the raw client by GLOBAL code (codes are unique across tenants). Returns
 * ONLY a masked projection — status + whether it's registered + the tenant's
 * display name — never the owner, item, or contact (SPEC §7 brokering). `null`
 * if the code is unknown or the tenant is disabled.
 */
export async function getPublicTracker(
  code: string,
  deps?: { prisma?: PrismaClient },
): Promise<PublicTracker | null> {
  const db = deps?.prisma ?? realPrisma;
  const row = await db.tracker.findFirst({
    where: { code },
    select: { status: true, ownerId: true, tenant: { select: { displayName: true, disabledAt: true } } },
  });
  if (!row || row.tenant.disabledAt) return null;
  return {
    code,
    status: row.status as TrackerStatusValue,
    registered: row.ownerId != null,
    tenantName: row.tenant.displayName,
  };
}

// ── registration + owner actions ─────────────────────────────────────────────

/**
 * Register ownership of a tracker (authenticated `tracker:register`). The code
 * must belong to the caller's OWN tenant (a foreign-tenant code is
 * `NotFoundError` — no cross-tenant oracle) and be UNREGISTERED. Uses a
 * compare-and-swap so two concurrent registrations can't both win.
 */
export async function registerTracker(
  code: string,
  input: unknown,
  deps?: DalDeps,
): Promise<Tracker> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:register");
  const { itemLabel } = parse(registerTrackerSchema, input);

  const existing = await ctx.scoped().tracker.findFirst({
    where: { code },
    select: { id: true, status: true },
  });
  if (!existing) throw new NotFoundError();
  if (!canApplyAction("register", (existing as { status: string }).status as TrackerStatusValue)) {
    throw new ConflictError("This tracker is already registered.");
  }

  const moved = await ctx.scoped().tracker.updateMany({
    where: { code, status: "UNREGISTERED" as TrackerStatus },
    data: {
      status: "ACTIVE" as TrackerStatus,
      ownerId: ctx.user.userId,
      registeredAt: new Date(),
      ...(itemLabel ? { itemLabel } : {}),
    },
  });
  if (moved.count === 0) throw new ConflictError("This tracker was just registered.");

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tracker.register",
    entityType: "Tracker",
    entityId: (existing as { id: string }).id,
  });

  return getMyTracker(code, deps);
}

/** Owner reports their tracker lost (ACTIVE → REPORTED_LOST). */
export async function reportTrackerLost(code: string, deps?: DalDeps): Promise<Tracker> {
  return ownerTransition(code, "reportLost", "REPORTED_LOST", deps);
}

/** Owner marks their tracker found again (REPORTED_LOST → ACTIVE). */
export async function markTrackerFound(code: string, deps?: DalDeps): Promise<Tracker> {
  return ownerTransition(code, "markFound", "ACTIVE", deps);
}

/** Shared owner-only state transition, confined to the caller's own tracker. */
async function ownerTransition(
  code: string,
  action: "reportLost" | "markFound",
  target: TrackerStatusValue,
  deps?: DalDeps,
): Promise<Tracker> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:register");

  const existing = await ctx.scoped().tracker.findFirst({
    where: { code },
    select: { id: true, status: true, ownerId: true },
  });
  if (!existing) throw new NotFoundError();
  // Only the OWNER may drive their tracker's loss state.
  if ((existing as { ownerId: string | null }).ownerId !== ctx.user.userId) {
    throw new ForbiddenError();
  }
  const from = (existing as { status: string }).status as TrackerStatusValue;
  if (!canApplyAction(action, from)) {
    throw new ConflictError(`Cannot ${action} a tracker that is ${from}.`);
  }

  await ctx.scoped().tracker.updateMany({
    where: { code, ownerId: ctx.user.userId },
    data: {
      status: target as TrackerStatus,
      ...(target === "REPORTED_LOST" ? { reportedLostAt: new Date() } : {}),
    },
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: `tracker.${action}`,
    entityType: "Tracker",
    entityId: (existing as { id: string }).id,
    diff: { status: { from, to: target } },
  });

  return getMyTracker(code, deps);
}

// ── staff link-on-find ───────────────────────────────────────────────────────

/**
 * Staff link a found tracker to an inventory item (`tracker:link`, Staff+),
 * recording `linkedItemId` and notifying the OWNER (best-effort, PII-free — the
 * finder is never surfaced to the owner and vice-versa; the platform brokers).
 * Both the tracker and the item must be in the caller's tenant.
 */
export async function linkTrackerToItem(
  code: string,
  input: unknown,
  deps?: DalDeps,
): Promise<Tracker> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:link");
  const { itemId } = parse(linkTrackerSchema, input);

  const tracker = await ctx.scoped().tracker.findFirst({
    where: { code },
    select: { id: true, status: true, ownerId: true },
  });
  if (!tracker) throw new NotFoundError();

  // The item must exist in the caller's tenant (scoped → cross-tenant = null).
  const item = await ctx.scoped().item.findFirst({
    where: { id: itemId },
    select: { id: true, category: true },
  });
  if (!item) throw new NotFoundError();

  await ctx.scoped().tracker.updateMany({
    where: { code },
    data: { linkedItemId: itemId },
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "tracker.link",
    entityType: "Tracker",
    entityId: (tracker as { id: string }).id,
    diff: { linkedItemId: itemId },
  });

  // Notify the owner if registered — best-effort, PII-free (code + category only).
  const ownerId = (tracker as { ownerId: string | null }).ownerId;
  if (ownerId) {
    await notifyTrackerLinked(
      { ownerUserId: ownerId, itemCategory: (item as { category: string }).category, trackerCode: code },
      { prisma: ctx.prisma },
    );
  }

  return getTenantTracker(code, deps);
}

// ── system: recover on collection ────────────────────────────────────────────

/**
 * SYSTEM hook (no auth): when a claim on an item is COLLECTED, mark any tracker
 * linked to that item as RECOVERED. Called from the claims flow with an explicit
 * tenant; BEST-EFFORT — it never throws, so it can't fail a claim collection.
 */
export async function recoverTrackersForItem(
  input: { itemId: string; tenantId: string },
  deps?: { prisma?: PrismaClient },
): Promise<number> {
  const db = deps?.prisma ?? realPrisma;
  try {
    const r = await db.tracker.updateMany({
      where: {
        tenantId: input.tenantId,
        linkedItemId: input.itemId,
        status: { in: ["ACTIVE", "REPORTED_LOST"] as TrackerStatus[] },
      },
      data: { status: "RECOVERED" as TrackerStatus },
    });
    return r.count;
  } catch {
    return 0; // never break claim collection
  }
}

// ── internal reads ───────────────────────────────────────────────────────────

/** Re-read a tracker the caller owns (tenant-scoped). */
async function getMyTracker(code: string, deps?: DalDeps): Promise<Tracker> {
  const ctx = await requireContext(deps);
  const row = await ctx.scoped().tracker.findFirst({ where: { code } });
  if (!row) throw new NotFoundError();
  return row as Tracker;
}

/** Fetch one tenant tracker as staff (Staff+, tenant-scoped). Used for QR + link. */
export async function getTenantTracker(code: string, deps?: DalDeps): Promise<Tracker> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "tracker:link");
  const row = await ctx.scoped().tracker.findFirst({ where: { code } });
  if (!row) throw new NotFoundError();
  return row as Tracker;
}

// ── code generation ──────────────────────────────────────────────────────────

/**
 * A cryptographically-random `B2Y-XXXX-XX` code, collision-checked globally (and
 * against `seen` codes minted earlier in the same batch that aren't persisted
 * yet). Throws after a bounded number of attempts rather than spin forever.
 */
async function generateTrackerCode(
  db: Pick<PrismaClient, "tracker">,
  seen: Set<string>,
): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = randomBytes(6);
    let body = "";
    for (let i = 0; i < 6; i += 1) {
      body += TRACKER_CODE_ALPHABET[bytes[i]! % TRACKER_CODE_ALPHABET.length];
    }
    const code = formatTrackerCode(body);
    if (seen.has(code)) continue;
    const clash = await db.tracker.findFirst({ where: { code }, select: { id: true } });
    if (!clash) {
      seen.add(code);
      return code;
    }
  }
  throw new ConflictError("Could not allocate a unique tracker code; please retry.");
}
