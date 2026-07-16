import type { MaskedMatch } from "@/lib/search";

/**
 * Isomorphic Meta webhook helpers (issue #14; SPEC §10.7, §11). PURE + total:
 * webhook parsing, the GET verification handshake, deep-link building, and the
 * PII-free chat reply copy. No secrets, no I/O — the signature verify, media
 * fetch, and Send API live in the server-only services. Keeping these pure means
 * the tricky payload-shape handling is unit-tested without a network or DB.
 *
 * The reply copy consumes ONLY the masked-match projection (`MaskedMatch` has no
 * name/photo/exact-location), so a chat reply can never leak PII by construction.
 */

export type ChatChannel = "MESSENGER" | "WHATSAPP";

/**
 * The per-tenant Meta config as stored under `Tenant.settings.meta`. Routing ids
 * + the low-value verify token are plaintext; the powerful Page/WA ACCESS tokens
 * are stored only as AES-GCM ciphertext (`encrypted*Token`) — never plaintext.
 */
export interface StoredMeta {
  pageId?: string;
  phoneNumberId?: string;
  encryptedPageToken?: string;
  encryptedWaToken?: string;
}

/** Pure, defensive read of `settings.meta` from a tenant's `settings` JSON. */
export function parseStoredMeta(settings: unknown): StoredMeta {
  const meta = asRecord(asRecord(settings)?.meta);
  if (!meta) return {};
  const out: StoredMeta = {};
  for (const k of ["pageId", "phoneNumberId", "encryptedPageToken", "encryptedWaToken"] as const) {
    const v = asString(meta[k]);
    if (v) out[k] = v;
  }
  return out;
}

/** The NON-secret projection safe to return from a getter (never a token). */
export interface MetaConfigView {
  pageId: string | null;
  phoneNumberId: string | null;
  hasPageToken: boolean;
  hasWaToken: boolean;
}

export function metaConfigView(stored: StoredMeta): MetaConfigView {
  return {
    pageId: stored.pageId ?? null,
    phoneNumberId: stored.phoneNumberId ?? null,
    hasPageToken: Boolean(stored.encryptedPageToken),
    hasWaToken: Boolean(stored.encryptedWaToken),
  };
}

export interface IncomingChatMessage {
  channel: ChatChannel;
  /** Page id (Messenger) or phone_number_id (WhatsApp) → resolves the tenant. */
  routingId: string;
  /** RAW sender id (PSID / WA phone). Hashed before it ever touches the DB. */
  senderId: string;
  kind: "text" | "image" | "unsupported";
  text?: string;
  /** Messenger delivers a direct CDN url; WhatsApp delivers a media id instead. */
  mediaUrl?: string;
  mediaId?: string;
  mimeType?: string;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function asString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

// ── GET verification handshake ───────────────────────────────────────────────

/**
 * Meta's subscription handshake: echo `hub.challenge` iff `hub.mode` is
 * `subscribe` AND `hub.verify_token` equals the expected token. Returns the
 * challenge string to echo, or `null` to reject (403).
 */
export function handshakeChallenge(
  params: URLSearchParams,
  expectedToken: string | null | undefined,
): string | null {
  if (!expectedToken) return null;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (mode === "subscribe" && token === expectedToken && challenge) return challenge;
  return null;
}

// ── inbound webhook parsing ──────────────────────────────────────────────────

/** Parse a Messenger `page` webhook into normalized messages. Unknown → []. */
export function parseMessengerWebhook(payload: unknown): IncomingChatMessage[] {
  const root = asRecord(payload);
  if (!root || root.object !== "page") return [];
  const out: IncomingChatMessage[] = [];
  for (const entryRaw of asArray(root.entry)) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;
    const routingId = asString(entry.id);
    if (!routingId) continue;
    for (const evRaw of asArray(entry.messaging)) {
      const ev = asRecord(evRaw);
      const sender = asRecord(ev?.sender);
      const message = asRecord(ev?.message);
      const senderId = asString(sender?.id);
      if (!senderId || !message) continue;
      // Ignore echoes of our own outbound messages.
      if (message.is_echo === true) continue;

      const text = asString(message.text);
      const attachments = asArray(message.attachments);
      const image = attachments
        .map(asRecord)
        .find((a) => a?.type === "image");
      if (image) {
        const url = asString(asRecord(image.payload)?.url);
        out.push({ channel: "MESSENGER", routingId, senderId, kind: "image", mediaUrl: url });
      } else if (text) {
        out.push({ channel: "MESSENGER", routingId, senderId, kind: "text", text });
      } else {
        out.push({ channel: "MESSENGER", routingId, senderId, kind: "unsupported" });
      }
    }
  }
  return out;
}

/** Parse a WhatsApp Cloud API webhook into normalized messages. Unknown → []. */
export function parseWhatsAppWebhook(payload: unknown): IncomingChatMessage[] {
  const root = asRecord(payload);
  if (!root || root.object !== "whatsapp_business_account") return [];
  const out: IncomingChatMessage[] = [];
  for (const entryRaw of asArray(root.entry)) {
    const entry = asRecord(entryRaw);
    for (const changeRaw of asArray(entry?.changes)) {
      const value = asRecord(asRecord(changeRaw)?.value);
      if (!value) continue;
      const routingId = asString(asRecord(value.metadata)?.phone_number_id);
      if (!routingId) continue;
      for (const msgRaw of asArray(value.messages)) {
        const msg = asRecord(msgRaw);
        const senderId = asString(msg?.from);
        if (!msg || !senderId) continue;
        if (msg.type === "text") {
          const text = asString(asRecord(msg.text)?.body);
          out.push(
            text
              ? { channel: "WHATSAPP", routingId, senderId, kind: "text", text }
              : { channel: "WHATSAPP", routingId, senderId, kind: "unsupported" },
          );
        } else if (msg.type === "image") {
          const img = asRecord(msg.image);
          out.push({
            channel: "WHATSAPP",
            routingId,
            senderId,
            kind: "image",
            mediaId: asString(img?.id),
            mimeType: asString(img?.mime_type),
          });
        } else {
          out.push({ channel: "WHATSAPP", routingId, senderId, kind: "unsupported" });
        }
      }
    }
  }
  return out;
}

// ── deep link + reply copy ───────────────────────────────────────────────────

/** Absolute deep link into the public flow. A `ref` → the claim page; else search. */
export function buildDeepLink(base: string, tenantSlug: string | null, ref?: string): string {
  const root = base.replace(/\/+$/, "");
  const q = tenantSlug ? `?t=${encodeURIComponent(tenantSlug)}` : "";
  return ref ? `${root}/claim/${encodeURIComponent(ref)}${q}` : `${root}/search${q}`;
}

const CONFIDENCE_LABEL: Record<string, string> = { likely: "likely match", possible: "possible match" };

/**
 * Build the chat reply text from MASKED matches only. Never includes a photo,
 * name, or exact location — `MaskedMatch` has none of those fields. Each match
 * links to its own claim page; a no-match reply links to search.
 */
export function buildReplyText(
  matches: MaskedMatch[],
  opts: { base: string; tenantSlug: string | null; degraded?: boolean; maxItems?: number },
): string {
  const { base, tenantSlug, degraded } = opts;
  if (degraded) {
    return `Sorry — I couldn't process that just now. You can search anytime here: ${buildDeepLink(base, tenantSlug)}`;
  }
  if (matches.length === 0) {
    return `I couldn't find a confident match yet. We'll keep looking — search or report anytime: ${buildDeepLink(base, tenantSlug)}`;
  }
  const shown = matches.slice(0, opts.maxItems ?? 3);
  const lines = shown.map((m) => {
    const where = m.area ? ` near ${m.area}` : "";
    const label = CONFIDENCE_LABEL[m.confidence] ?? "match";
    return `• ${m.category} (${label}) found ${m.foundAt}${where} — ${buildDeepLink(base, tenantSlug, m.ref)}`;
  });
  const header =
    matches.length === 1
      ? `I found a possible match:`
      : `I found ${matches.length} possible matches (showing ${shown.length}):`;
  return [header, ...lines, `If one looks like yours, tap the link to start a claim.`].join("\n");
}
