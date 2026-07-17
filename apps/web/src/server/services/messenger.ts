import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/lib/env";
import {
  buildDeepLink,
  buildReplyText,
  parseMessengerWebhook,
  parseStoredMeta,
  parseWhatsAppWebhook,
  type ChatChannel,
  type IncomingChatMessage,
} from "@/lib/meta";
import { prisma as realPrisma } from "@/server/db";
import { searchByImage, searchByText } from "@/server/dal/search";
import { checkMessengerRateLimit } from "@/server/rate-limit/messenger";

import { decryptSecret, hashExternalId } from "./crypto";
import { fetchGraphMedia, resolveWhatsAppMediaUrl, sendGraphMessage } from "./meta-graph";

/**
 * Messenger / WhatsApp bot orchestration (issue #14; SPEC §10.7, §11).
 *
 * The webhook route verifies the platform HMAC, then hands the raw payload here.
 * This module: routes the event to a tenant by Page-id / phone-number-id, records
 * a HASHED identity (never the raw PSID/phone), rate-limits per sender, runs the
 * existing masked search, and replies with masked matches + a deep link — never
 * a photo or PII. Every outbound call is best-effort (a dead Graph endpoint can
 * never throw onto the webhook path — we always 200 Meta).
 */

export interface ResolvedBotTenant {
  id: string;
  slug: string;
  pageToken: string | null;
  waToken: string | null;
}

export interface MessengerDeps {
  prisma?: PrismaClient;
  searchByText?: typeof searchByText;
  searchByImage?: typeof searchByImage;
  fetchMedia?: typeof fetchGraphMedia;
  resolveMediaUrl?: typeof resolveWhatsAppMediaUrl;
  sendMessage?: typeof sendGraphMessage;
  rateLimit?: typeof checkMessengerRateLimit;
  /** Decrypt seam — defaults to the AES-GCM decrypt with the env key. */
  decrypt?: (encrypted: string) => string;
  baseUrl?: string;
  now?: number;
}

export type HandleOutcome =
  | { action: "no_tenant" }
  | { action: "rate_limited" }
  | { action: "no_token" }
  | { action: "searched"; matchCount: number; degraded: boolean; sent: boolean }
  | { action: "unsupported"; sent: boolean };

/**
 * Resolve the tenant that owns an incoming Page-id (Messenger) / phone-number-id
 * (WhatsApp), reading `settings.meta`. MVP: scans active tenants in-process
 * (settings is JSON, unindexed) — moves to a dedicated indexed column at scale.
 * Returns the tenant + its DECRYPTED send token (server-only, system read).
 */
export async function resolveTenantByMetaRoute(
  channel: ChatChannel,
  routingId: string,
  deps: MessengerDeps = {},
): Promise<ResolvedBotTenant | null> {
  const db = deps.prisma ?? realPrisma;
  const rows = await db.tenant.findMany({
    where: { disabledAt: null },
    select: { id: true, slug: true, settings: true },
  });
  for (const row of rows) {
    const meta = parseStoredMeta(row.settings);
    const matches =
      channel === "MESSENGER" ? meta.pageId === routingId : meta.phoneNumberId === routingId;
    if (!matches) continue;
    const decryptFn = deps.decrypt ?? ((enc: string) => decryptSecret(enc));
    const decrypt = (enc?: string): string | null => {
      if (!enc) return null;
      try {
        return decryptFn(enc);
      } catch {
        return null; // a bad key / corrupt value must not crash the webhook path
      }
    };
    return {
      id: row.id,
      slug: row.slug,
      pageToken: decrypt(meta.encryptedPageToken),
      waToken: decrypt(meta.encryptedWaToken),
    };
  }
  return null;
}

/**
 * Record (or fetch) the sender's identity, storing ONLY the channel-scoped HASH
 * of the external id (SPEC §11) — never the raw PSID/phone. Best-effort: returns
 * the linked userId (usually null for an anonymous chat searcher).
 */
export async function resolveOrCreateMessengerIdentity(
  channel: ChatChannel,
  rawSenderId: string,
  tenantId: string,
  deps: MessengerDeps = {},
): Promise<{ externalIdHash: string; userId: string | null }> {
  const db = deps.prisma ?? realPrisma;
  const externalIdHash = hashExternalId(channel, rawSenderId);
  const identity = await db.messengerIdentity.upsert({
    where: { channel_externalId: { channel, externalId: externalIdHash } },
    create: { channel, externalId: externalIdHash, tenantId },
    update: {},
    select: { userId: true },
  });
  return { externalIdHash, userId: identity.userId ?? null };
}

/** Fetch the query-image bytes for an inbound image message (SSRF-guarded). */
async function loadImageBytes(
  msg: IncomingChatMessage,
  token: string | null,
  deps: MessengerDeps,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const fetchMedia = deps.fetchMedia ?? fetchGraphMedia;
  try {
    if (msg.channel === "MESSENGER" && msg.mediaUrl) {
      return await fetchMedia(msg.mediaUrl, { token: token ?? undefined });
    }
    if (msg.channel === "WHATSAPP" && msg.mediaId && token) {
      const resolve = deps.resolveMediaUrl ?? resolveWhatsAppMediaUrl;
      const url = await resolve(msg.mediaId, token, {});
      if (!url) return null;
      return await fetchMedia(url, { token });
    }
  } catch {
    return null; // SSRF rejection / fetch failure → degraded reply
  }
  return null;
}

/** Handle one normalized inbound message end-to-end. Never throws. */
export async function handleIncomingMessage(
  msg: IncomingChatMessage,
  deps: MessengerDeps = {},
): Promise<HandleOutcome> {
  const tenant = await resolveTenantByMetaRoute(msg.channel, msg.routingId, deps);
  if (!tenant) return { action: "no_tenant" };

  const { externalIdHash, userId } = await resolveOrCreateMessengerIdentity(
    msg.channel,
    msg.senderId,
    tenant.id,
    deps,
  );

  const rateLimit = deps.rateLimit ?? checkMessengerRateLimit;
  const gate = await rateLimit(
    { channel: msg.channel, externalIdHash },
    deps.now != null ? { now: deps.now } : {},
  );
  if (!gate.allowed) return { action: "rate_limited" };

  const token = msg.channel === "MESSENGER" ? tenant.pageToken : tenant.waToken;
  const base = deps.baseUrl ?? env.APP_URL;
  const send = deps.sendMessage ?? sendGraphMessage;

  // Compose the outbound reply text.
  let replyText: string;
  let outcome: HandleOutcome;

  if (msg.kind === "text" && msg.text) {
    const doText = deps.searchByText ?? searchByText;
    const result = await doText({ tenantId: tenant.id, text: msg.text, channel: msg.channel, userId });
    replyText = buildReplyText(result.matches, { base, tenantSlug: tenant.slug, degraded: result.degraded });
    outcome = { action: "searched", matchCount: result.matches.length, degraded: result.degraded, sent: false };
  } else if (msg.kind === "image") {
    const media = await loadImageBytes(msg, token, deps);
    if (!media) {
      replyText = buildReplyText([], { base, tenantSlug: tenant.slug, degraded: true });
      outcome = { action: "searched", matchCount: 0, degraded: true, sent: false };
    } else {
      const doImage = deps.searchByImage ?? searchByImage;
      const result = await doImage({
        tenantId: tenant.id,
        bytes: media.bytes,
        contentType: media.contentType,
        channel: msg.channel,
        userId,
      });
      replyText = buildReplyText(result.matches, { base, tenantSlug: tenant.slug, degraded: result.degraded });
      outcome = { action: "searched", matchCount: result.matches.length, degraded: result.degraded, sent: false };
    }
  } else {
    replyText = `Send me a few words describing what you lost, or a photo of a similar item, and I'll search. ${buildDeepLink(base, tenant.slug)}`;
    outcome = { action: "unsupported", sent: false };
  }

  // Deliver — best-effort. Without a configured token we can't reply.
  if (token) {
    const sent =
      msg.channel === "MESSENGER"
        ? await send({ channel: "MESSENGER", recipientId: msg.senderId, text: replyText, token }, {})
        : await send({ channel: "WHATSAPP", phoneNumberId: msg.routingId, recipientId: msg.senderId, text: replyText, token }, {});
    if ("sent" in outcome) outcome.sent = sent;
  }
  return outcome;
}

/**
 * Top-level webhook processor: parse the (already signature-verified) payload for
 * the channel and handle each contained message. Returns per-message outcomes for
 * observability/testing. Never throws — a bad message can't fail the 200 to Meta.
 */
export async function processWebhook(
  channel: ChatChannel,
  payload: unknown,
  deps: MessengerDeps = {},
): Promise<HandleOutcome[]> {
  const messages =
    channel === "MESSENGER" ? parseMessengerWebhook(payload) : parseWhatsAppWebhook(payload);
  const outcomes: HandleOutcome[] = [];
  for (const msg of messages) {
    try {
      outcomes.push(await handleIncomingMessage(msg, deps));
    } catch (err) {
      console.error("[messenger] handler error:", err instanceof Error ? err.message : String(err));
    }
  }
  return outcomes;
}
