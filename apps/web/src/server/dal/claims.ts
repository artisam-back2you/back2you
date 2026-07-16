import "server-only";

import { randomBytes } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import type { ClaimStatus, ItemStatus } from "@/generated/prisma/enums";

import { maskReference } from "@/lib/search";
import {
  CLAIM_ACTIONS,
  canTransitionClaim,
  itemStatusForClaim,
  type ClaimAction,
  type ClaimStatusValue,
} from "@/lib/claim-status";

import { requireCan, requireContext, type DalContext, type DalDeps } from "./context";
import { prisma as realPrisma } from "@/server/db";
import { ConflictError, NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";
import {
  notifyClaimStatusChange,
  notifyNewClaim,
} from "@/server/services/notifications";
import { recoverTrackersForItem } from "@/server/dal/trackers";

/**
 * Claims DAL (SPEC §5.2 Claim, §8.1–2, §10.4; issue #11).
 *
 * Two surfaces:
 *   - PUBLIC (anonymous Default users): `initiateClaim` + `getClaimByReference`.
 *     Like search (#9) these take an explicit `tenantId` (resolved from the
 *     request) and use Prisma directly, pinned to that tenant. A claimant has no
 *     session, so a GUEST `DEFAULT` user is upserted to satisfy the FK and to
 *     carry the broker-able contact (never shown to finders).
 *   - STAFF: `listClaims` / `getClaim` / `processClaim` go through the
 *     tenant-scoped, RBAC-gated context (`claim:process`).
 *
 * The claim status machine is enforced server-side, and every status change is
 * coupled TRANSACTIONALLY to the item status (INITIATED→PENDING_CLAIM,
 * COLLECTED→RETURNED, REJECTED/EXPIRED→AVAILABLE) and audited.
 */

/** How long a fresh claim stays open before it can be swept to EXPIRED. */
export const CLAIM_TTL_DAYS = 14;
const GUEST_PASSWORD_SENTINEL = "!guest-no-login"; // invalid argon2 → verify fails closed

// ── public: initiate ─────────────────────────────────────────────────────────

export interface InitiateClaimInput {
  tenantId: string;
  /** The masked item reference from a search match (`M-XXXXXXX`). */
  itemRef: string;
  claimantName: string;
  /** Email or phone — how the platform will broker contact. */
  claimantContact: string;
  note?: string;
}

export interface InitiateClaimResult {
  referenceCode: string;
  claimId: string;
}

export interface ClaimDeps extends DalDeps {
  now?: () => Date;
}

/**
 * Initiate a claim on a matched item (public). Resolves the masked ref to an
 * AVAILABLE item, upserts a guest claimant, and — in ONE transaction — creates
 * the INITIATED claim and reserves the item (AVAILABLE→PENDING_CLAIM). Returns
 * the claim's unique reference code (the claimant's handle for collection).
 */
export async function initiateClaim(
  input: InitiateClaimInput,
  deps: ClaimDeps = {},
): Promise<InitiateClaimResult> {
  const db = deps.prisma ?? realPrisma;
  const now = deps.now?.() ?? new Date();

  const name = input.claimantName.trim();
  const contact = input.claimantContact.trim();
  if (name.length < 1 || contact.length < 3) {
    throw new ValidationError("A name and contact are required to claim.");
  }

  // Resolve the masked ref to an AVAILABLE item in this tenant. maskReference is
  // deterministic (#9), so we match it over the (bounded) available inventory.
  // A durable stored handle can replace this scan later; fine for the MVP.
  const available = (await db.item.findMany({
    where: { tenantId: input.tenantId, status: "AVAILABLE" as ItemStatus },
    select: { id: true, category: true },
  })) as Array<{ id: string; category: string }>;
  const match = available.find((it) => maskReference(it.id) === input.itemRef);
  if (!match) {
    // Either no such item, or it's no longer available (already claimed).
    throw new NotFoundError("That item isn't available to claim.");
  }
  const itemId = match.id;
  const itemCategory = match.category;

  const claimant = await upsertGuestClaimant(db, input.tenantId, name, contact);
  const referenceCode = await generateReferenceCode(db);
  const expiresAt = new Date(now.getTime() + CLAIM_TTL_DAYS * 24 * 3600_000);

  const claim = await db.$transaction(async (tx) => {
    // Re-reserve atomically: only flip an item that is STILL available, so two
    // concurrent claims can't both reserve it.
    const reserved = await tx.item.updateMany({
      where: { id: itemId, tenantId: input.tenantId, status: "AVAILABLE" as ItemStatus },
      data: { status: "PENDING_CLAIM" as ItemStatus },
    });
    if (reserved.count === 0) {
      throw new ConflictError("That item is already being claimed.");
    }

    return tx.claim.create({
      data: {
        tenantId: input.tenantId,
        itemId,
        claimantId: claimant.id,
        referenceCode,
        status: "INITIATED" as ClaimStatus,
        expiresAt,
        ...(input.note ? { verificationNotes: `Claimant note: ${input.note.trim()}` } : {}),
      },
      select: { id: true, referenceCode: true },
    });
  });

  await writeAudit(db, { userId: claimant.id, tenantId: input.tenantId }, {
    action: "claim.initiate",
    entityType: "Claim",
    entityId: claim.id,
    diff: { itemId, referenceCode },
  });

  // Notify (best-effort, never blocks/aborts the claim): staff get an in-app
  // alert; the claimant gets a "received" confirmation. Payloads are PII-free.
  await notifyNewClaim(
    { tenantId: input.tenantId, itemCategory, referenceCode },
    { prisma: db as PrismaClient },
  );
  await notifyClaimStatusChange(
    { claimantUserId: claimant.id, itemCategory, referenceCode, status: "INITIATED" },
    { prisma: db as PrismaClient },
  );

  return { referenceCode: claim.referenceCode, claimId: claim.id };
}

// ── public: confirmation by reference ────────────────────────────────────────

export interface ClaimConfirmation {
  referenceCode: string;
  status: ClaimStatusValue;
  category: string;
  foundAt: string;
  createdAt: string;
  expiresAt: string;
  claimantFirstName: string | null;
  /** Collection point (the claimant needs this to collect) — safe to reveal. */
  location:
    | {
        name: string;
        building: string | null;
        room: string | null;
        latitude: number | null;
        longitude: number | null;
      }
    | null;
  officeHours: string;
}

/**
 * Fetch a claim's confirmation + collection instructions by its reference code
 * (public — the code is the claimant's secret handle). Reveals the collection
 * location (they must know where to go) but NEVER the finder's identity/contact.
 */
export async function getClaimByReference(
  tenantId: string,
  referenceCode: string,
  deps: ClaimDeps = {},
): Promise<ClaimConfirmation> {
  const db = deps.prisma ?? realPrisma;

  const claim = await db.claim.findFirst({
    where: { tenantId, referenceCode },
    select: {
      referenceCode: true,
      status: true,
      createdAt: true,
      expiresAt: true,
      claimant: { select: { name: true } },
      item: {
        select: {
          category: true,
          foundAt: true,
          location: {
            select: {
              name: true,
              building: true,
              room: true,
              latitude: true,
              longitude: true,
            },
          },
        },
      },
    },
  });
  if (!claim) throw new NotFoundError("We couldn't find a claim with that reference.");

  return {
    referenceCode: claim.referenceCode,
    status: claim.status as ClaimStatusValue,
    category: claim.item.category,
    foundAt: claim.item.foundAt.toISOString().slice(0, 10),
    createdAt: claim.createdAt.toISOString(),
    expiresAt: claim.expiresAt.toISOString(),
    claimantFirstName: firstName(claim.claimant?.name ?? null),
    location: claim.item.location
      ? {
          name: claim.item.location.name,
          building: claim.item.location.building,
          room: claim.item.location.room,
          latitude: claim.item.location.latitude,
          longitude: claim.item.location.longitude,
        }
      : null,
    officeHours: await tenantOfficeHours(db, tenantId),
  };
}

// ── staff: queue / detail / process ──────────────────────────────────────────

export interface ClaimSummary {
  id: string;
  referenceCode: string;
  status: ClaimStatusValue;
  createdAt: Date;
  expiresAt: Date;
  itemId: string;
  itemName: string;
  itemCategory: string;
  claimantName: string;
  /** Staff CAN see contact — they broker the return. */
  claimantContact: string | null;
}

/** Staff claim queue (SPEC §10.4 GET /api/claims), tenant-scoped, optional status filter. */
export async function listClaims(
  input: { status?: ClaimStatusValue; take?: number } = {},
  deps?: DalDeps,
): Promise<ClaimSummary[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "claim:process");

  const take = Math.min(Math.max(input.take ?? 50, 1), 100);
  const rows = await ctx.scoped().claim.findMany({
    where: { ...(input.status ? { status: input.status as ClaimStatus } : {}) },
    orderBy: [{ createdAt: "desc" }],
    take,
    select: claimSummarySelect,
  });
  return (rows as ClaimRow[]).map(toClaimSummary);
}

/** Staff claim detail. */
export async function getClaim(id: string, deps?: DalDeps): Promise<ClaimSummary> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "claim:process");
  const row = await ctx.scoped().claim.findFirst({
    where: { id },
    select: claimSummarySelect,
  });
  if (!row) throw new NotFoundError();
  return toClaimSummary(row as ClaimRow);
}

/**
 * Process a claim (staff): verify / approve / reject / collect. Enforces the
 * claim state machine and, in ONE transaction, couples the item status
 * (COLLECTED→RETURNED, REJECTED→AVAILABLE) and audits the decision.
 */
export async function processClaim(
  id: string,
  action: ClaimAction,
  opts: { notes?: string } = {},
  deps?: DalDeps,
): Promise<ClaimSummary> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "claim:process");
  const tenantId = ctx.tenantId;
  if (!tenantId) throw new ValidationError("Staff must act within a tenant.");

  const target = CLAIM_ACTIONS[action] as ClaimStatusValue;

  const current = await ctx.scoped().claim.findFirst({
    where: { id },
    select: { id: true, status: true, itemId: true, claimantId: true },
  });
  if (!current) throw new NotFoundError();

  const from = (current as { status: string }).status as ClaimStatusValue;
  if (!canTransitionClaim(from, target)) {
    throw new ConflictError(`Cannot ${action} a claim that is ${from}.`);
  }

  const itemStatus = itemStatusForClaim(target);
  const now = new Date();

  await ctx.prisma.$transaction(async (tx) => {
    // Compare-and-swap: only advance a claim that is STILL in `from`, so two
    // concurrent staff actions can't both apply (last-write-wins) — mirrors the
    // atomic item reservation in `initiateClaim`.
    const moved = await tx.claim.updateMany({
      where: { id, tenantId, status: from as ClaimStatus },
      data: {
        status: target as ClaimStatus,
        processedById: ctx.user.userId,
        ...(opts.notes ? { verificationNotes: opts.notes.trim() } : {}),
        ...(target === "VERIFIED" ? { verifiedAt: now } : {}),
        ...(target === "COLLECTED" ? { collectedAt: now } : {}),
      },
    });
    if (moved.count === 0) {
      throw new ConflictError("This claim was just updated by someone else.");
    }
    if (itemStatus) {
      await tx.item.updateMany({
        where: { id: (current as { itemId: string }).itemId, tenantId },
        data: { status: itemStatus as ItemStatus },
      });
    }
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: `claim.${action}`,
    entityType: "Claim",
    entityId: id,
    diff: { status: { from, to: target }, ...(itemStatus ? { itemStatus } : {}) },
  });

  const summary = await getClaim(id, deps);

  // Notify the claimant of the new status (best-effort, PII-free).
  await notifyClaimStatusChange(
    {
      claimantUserId: (current as { claimantId: string }).claimantId,
      itemCategory: summary.itemCategory,
      referenceCode: summary.referenceCode,
      status: target,
    },
    { prisma: ctx.prisma },
  );

  // On collection, recover any tracker linked to this item (#12 seam, best-effort
  // — a tracker update can never fail the claim collection it rides on).
  if (target === "COLLECTED") {
    await recoverTrackersForItem(
      { itemId: (current as { itemId: string }).itemId, tenantId },
      { prisma: ctx.prisma },
    );
  }

  return summary;
}

// ── internal helpers ─────────────────────────────────────────────────────────

const claimSummarySelect = {
  id: true,
  referenceCode: true,
  status: true,
  createdAt: true,
  expiresAt: true,
  itemId: true,
  item: { select: { name: true, category: true } },
  claimant: { select: { name: true, email: true, phone: true } },
} as const;

interface ClaimRow {
  id: string;
  referenceCode: string;
  status: string;
  createdAt: Date;
  expiresAt: Date;
  itemId: string;
  item: { name: string; category: string };
  claimant: { name: string; email: string | null; phone: string | null } | null;
}

function toClaimSummary(row: ClaimRow): ClaimSummary {
  return {
    id: row.id,
    referenceCode: row.referenceCode,
    status: row.status as ClaimStatusValue,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    itemId: row.itemId,
    itemName: row.item.name,
    itemCategory: row.item.category,
    claimantName: row.claimant?.name ?? "Unknown",
    claimantContact: row.claimant?.email ?? row.claimant?.phone ?? null,
  };
}

/** Upsert a guest DEFAULT user to carry the (broker-able) claimant contact. */
async function upsertGuestClaimant(
  db: Pick<PrismaClient, "user">,
  tenantId: string,
  name: string,
  contact: string,
): Promise<{ id: string }> {
  const isEmail = contact.includes("@");
  const username = `guest:${contact.toLowerCase()}`;
  return db.user.upsert({
    where: { tenantId_username: { tenantId, username } },
    update: { name, ...(isEmail ? { email: contact } : { phone: contact }) },
    create: {
      tenantId,
      username,
      passwordHash: GUEST_PASSWORD_SENTINEL,
      role: "DEFAULT",
      name,
      ...(isEmail ? { email: contact } : { phone: contact }),
    },
    select: { id: true },
  });
}

/** Cryptographically-random, collision-checked reference code `CLM-XXXX-XXXX`. */
async function generateReferenceCode(
  db: Pick<PrismaClient, "claim">,
): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const raw = randomBytes(5).toString("hex").toUpperCase(); // 10 hex chars
    const code = `CLM-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    const clash = await db.claim.findUnique({
      where: { referenceCode: code },
      select: { id: true },
    });
    if (!clash) return code;
  }
  throw new ConflictError("Could not allocate a claim reference; please retry.");
}

async function tenantOfficeHours(
  db: Pick<PrismaClient, "tenant">,
  tenantId: string,
): Promise<string> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true },
  });
  const settings = tenant?.settings;
  const hours =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).officeHours
      : undefined;
  return typeof hours === "string" && hours.trim()
    ? hours
    : "Mon–Fri, 9:00am–5:00pm";
}

function firstName(full: string | null): string | null {
  if (!full) return null;
  return full.trim().split(/\s+/)[0] ?? null;
}

// Re-export for sibling modules/tests.
export type { DalContext };
