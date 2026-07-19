import "server-only";

import { randomBytes } from "node:crypto";

import { toSql } from "pgvector";

import { env } from "@/lib/env";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  createLostReportSchema,
  type LostReportConfirmation,
} from "@/lib/schemas/lost-report";
import { prisma as realPrisma } from "@/server/db";
import { notifyLostReportMatch } from "@/server/services/notifications";
import { embedText, isVoyageConfigured, type VoyageDeps } from "@/server/services/voyage";

import { writeAudit } from "./audit";
import { ValidationError } from "./errors";

/**
 * Lost-report DAL (SPEC §8.1; issue #46; AGENT.md §7, §8).
 *
 * A visitor registers a lost item to be notified when a matching found item is
 * logged. PUBLIC + anonymous (like search/claims): no session, so it takes an
 * explicit `tenantId` (resolved from the request host/slug) and every query is
 * pinned to it. The `description` is embedded (Voyage `document`) so a newly
 * logged found item can be matched against OPEN reports — cross-modal, in the
 * same 1024-dim space as the photo index (#9).
 *
 * Privacy (SPEC §6/§7): a match notification carries ONLY the report's own
 * reference + the found item's category — never the finder's identity, a photo,
 * or an exact location. Matching + notifying is BEST-EFFORT and never throws onto
 * the item-creation path it rides on.
 */

const GUEST_PASSWORD_SENTINEL = "!guest-no-login"; // invalid argon2 → verify fails closed
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford-ish, no ambiguous glyphs
/** Similarity floor for a "likely match" (mirrors the search default, #9/#10). */
const MATCH_SIMILARITY_FLOOR = 0.45;

export interface LostReportDeps {
  prisma?: PrismaClient;
  embedText?: typeof embedText;
  voyageConfigured?: () => boolean;
  voyageOptions?: Pick<VoyageDeps, "maxAttempts" | "timeoutMs">;
}

// ── create (public) ──────────────────────────────────────────────────────────

/**
 * Register a lost-item report for a tenant. Anonymous; if a `contact` is given we
 * upsert a guest `DEFAULT` user (contact-derived, unusable password) to carry the
 * reporter identity and enable the match notification. The description is embedded
 * best-effort (a Voyage outage leaves `embeddedAt = null`, retryable by backfill).
 */
export async function createLostReport(
  tenantId: string,
  input: unknown,
  deps: LostReportDeps = {},
): Promise<LostReportConfirmation> {
  const db = deps.prisma ?? realPrisma;

  const parsed = createLostReportSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const { category, description, contact, notifyOptIn } = parsed.data;

  const reporterId = contact ? (await upsertGuestReporter(db, tenantId, contact)).id : null;
  // Notifications need a reporter to reach; default the opt-in on when a contact
  // is supplied (and never notify a report with no reporter).
  const notify = reporterId != null && (notifyOptIn ?? true);
  const referenceCode = await generateReferenceCode(db);

  const report = await db.lostReport.create({
    data: {
      tenantId,
      reporterId,
      referenceCode,
      category,
      description,
      contact: contact ?? null,
      status: "OPEN",
      notifyOptIn: notify,
    },
    select: { id: true, referenceCode: true },
  });

  await embedReportDescription(db, report.id, tenantId, description, deps);

  if (reporterId) {
    await writeAudit(db, { userId: reporterId, tenantId }, {
      action: "lost_report.create",
      entityType: "LostReport",
      entityId: report.id,
      diff: { category },
    });
  }

  // A freshly created report is OPEN by definition.
  return {
    id: report.id,
    referenceCode: report.referenceCode,
    status: "OPEN",
    notifyEnabled: notify,
  };
}

// ── match hook (system) ──────────────────────────────────────────────────────

/**
 * SYSTEM hook: when a found item's photos are embedded, notify the reporters of
 * any OPEN, opted-in lost report whose embedding is a likely match. Called
 * best-effort from the photo-attach path with an explicit tenant; it NEVER throws
 * (a matching hiccup can't fail item/photo creation). Returns the match count.
 */
export async function matchLostReportsForItem(
  input: { itemId: string; tenantId: string },
  deps: { prisma?: PrismaClient } = {},
): Promise<number> {
  const db = deps.prisma ?? realPrisma;
  try {
    const item = await db.item.findFirst({
      where: { id: input.itemId, tenantId: input.tenantId },
      select: { category: true },
    });
    if (!item) return 0;

    // Cosine KNN of this item's photo embeddings against OPEN, opted-in reports.
    const rows = await db.$queryRaw<
      Array<{ id: string; reporterId: string; referenceCode: string; distance: number }>
    >`
      SELECT lr.id AS id,
             lr."reporterId" AS "reporterId",
             lr."referenceCode" AS "referenceCode",
             MIN(p.embedding <=> lr.embedding) AS distance
      FROM "LostReport" lr
      JOIN "ItemPhoto" p
        ON p."itemId" = ${input.itemId}
       AND p."tenantId" = ${input.tenantId}
       AND p.embedding IS NOT NULL
      WHERE lr."tenantId" = ${input.tenantId}
        AND lr.status = 'OPEN'::"LostReportStatus"
        AND lr."notifyOptIn" = true
        AND lr.embedding IS NOT NULL
        AND lr."reporterId" IS NOT NULL
      GROUP BY lr.id, lr."reporterId", lr."referenceCode"`;

    let matched = 0;
    for (const r of rows) {
      const similarity = 1 - Number(r.distance);
      if (similarity < MATCH_SIMILARITY_FLOOR) continue;

      // Mark MATCHED first so a duplicate embed pass can't re-notify the reporter.
      const moved = await db.lostReport.updateMany({
        where: { id: r.id, tenantId: input.tenantId, status: "OPEN" },
        data: { status: "MATCHED", matchedItemId: input.itemId },
      });
      if (moved.count === 0) continue;

      await notifyLostReportMatch(
        { reporterUserId: r.reporterId, itemCategory: item.category, referenceCode: r.referenceCode },
        { prisma: db },
      );
      matched += 1;
    }
    return matched;
  } catch {
    return 0; // never break item/photo creation
  }
}

// ── internals ────────────────────────────────────────────────────────────────

/** Embed the report description (Voyage `document`) and store it. Best-effort. */
async function embedReportDescription(
  db: PrismaClient,
  reportId: string,
  tenantId: string,
  description: string,
  deps: LostReportDeps,
): Promise<void> {
  const configured = deps.voyageConfigured ?? (() => isVoyageConfigured());
  if (!configured()) return; // leave embeddedAt null; retryable by a backfill
  const embed = deps.embedText ?? embedText;
  try {
    const vector = await embed(description, "document", deps.voyageOptions);
    await db.$executeRaw`
      UPDATE "LostReport"
      SET embedding = ${toSql(vector)}::vector,
          "embeddingModel" = ${env.VOYAGE_EMBED_MODEL},
          "embeddedAt" = now()
      WHERE id = ${reportId} AND "tenantId" = ${tenantId}`;
  } catch {
    /* embedding is best-effort — the report still persists and is retryable */
  }
}

/** Upsert a guest reporter keyed by contact (unusable password → can't log in). */
async function upsertGuestReporter(
  db: Pick<PrismaClient, "user">,
  tenantId: string,
  contact: string,
): Promise<{ id: string }> {
  const isEmail = contact.includes("@");
  const username = `guest:${contact.toLowerCase()}`;
  return db.user.upsert({
    where: { tenantId_username: { tenantId, username } },
    update: isEmail ? { email: contact } : { phone: contact },
    create: {
      tenantId,
      username,
      passwordHash: GUEST_PASSWORD_SENTINEL,
      role: "DEFAULT",
      name: "Guest",
      ...(isEmail ? { email: contact } : { phone: contact }),
    },
    select: { id: true },
  });
}

/** A unique `LR-XXXX-XXXX` reference, collision-checked (bounded retries). */
async function generateReferenceCode(db: Pick<PrismaClient, "lostReport">): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = randomBytes(8);
    let body = "";
    for (let i = 0; i < 8; i += 1) body += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
    const code = `LR-${body.slice(0, 4)}-${body.slice(4, 8)}`;
    const clash = await db.lostReport.findFirst({ where: { referenceCode: code }, select: { id: true } });
    if (!clash) return code;
  }
  throw new ValidationError("Could not allocate a reference code; please retry.");
}
