import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";

import type { AuthUser } from "@/server/auth/context";

/**
 * Audit hook seam for privileged mutations (SPEC §12, AGENT.md §7, §9).
 *
 * This is the write side of the audit trail: DAL mutation functions call
 * `writeAudit()` to record who did what, to which entity, in which tenant. The
 * full read UI + retention policy land with the reports epic; a minimal, working
 * writer is sufficient here — but the seam must exist so mutations are auditable
 * from day one.
 *
 * SECURITY: never record secrets, tokens, passwords, or raw embeddings/photos in
 * `diff` (AGENT.md §9). Callers pass only safe, high-level field changes.
 */

export interface AuditEvent {
  /** Verb-ish action key, e.g. "item.create", "claim.approve". */
  action: string;
  /** Model name, e.g. "Item". */
  entityType: string;
  entityId?: string | null;
  /** Safe, non-sensitive summary of what changed. */
  diff?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

/** The subset of Prisma the audit writer needs — keeps it mockable in tests. */
export interface AuditSink {
  auditLog: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

/**
 * Persist an audit record for `actor` acting within `tenantId`. Best-effort:
 * a logging failure must never abort the underlying business mutation, so
 * callers may `void writeAudit(...)` or await within their transaction as
 * appropriate. Here we surface errors to the caller who decides.
 */
export async function writeAudit(
  db: AuditSink | PrismaClient,
  actor: Pick<AuthUser, "userId" | "tenantId">,
  event: AuditEvent,
): Promise<void> {
  await db.auditLog.create({
    data: {
      tenantId: actor.tenantId ?? null,
      actorUserId: actor.userId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId ?? null,
      diff: (event.diff ?? undefined) as never,
      ip: event.ip ?? null,
      userAgent: event.userAgent ?? null,
    },
  });
}
