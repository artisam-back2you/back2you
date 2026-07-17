import "server-only";

/**
 * Meta Graph HTTP layer (issue #14; SPEC §10.7, §11; AGENT.md §4 SSRF).
 *
 * Two outbound concerns, both hardened against SSRF — webhook payloads carry
 * attacker-influenced media urls, so every fetch host is checked against a hard
 * ALLOWLIST before a request is made, with an AbortController timeout and a
 * max-bytes cap on downloads. The Send API host is fixed (`graph.facebook.com`),
 * never user-derived. A `deps.fetch` seam keeps it unit-testable with no network.
 */

const GRAPH_HOST = "graph.facebook.com";
const GRAPH_VERSION = "v20.0";

/** Hosts we will fetch media bytes from. Everything else is refused (SSRF guard). */
export function isAllowedGraphHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === GRAPH_HOST ||
    h === "lookaside.fbsbx.com" ||
    h.endsWith(".fbsbx.com") ||
    h.endsWith(".fbcdn.net")
  );
}

export class GraphHostNotAllowedError extends Error {
  constructor(host: string) {
    super(`Refusing to fetch media from non-allowlisted host: ${host}`);
    this.name = "GraphHostNotAllowedError";
  }
}

/** Parse + SSRF-check a media url; only https on an allowlisted host is accepted. */
export function assertAllowedMediaUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new GraphHostNotAllowedError(rawUrl);
  }
  if (url.protocol !== "https:" || !isAllowedGraphHost(url.hostname)) {
    throw new GraphHostNotAllowedError(url.hostname);
  }
  return url;
}

export interface GraphDeps {
  fetch?: typeof fetch;
}

export interface FetchedMedia {
  bytes: Uint8Array;
  contentType: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 12 * 1024 * 1024; // 12 MB — mirrors the storage byte cap.
const MAX_REDIRECTS = 3;

/**
 * Fetch media bytes from an ALLOWLISTED Meta host with a timeout + byte cap.
 * Throws {@link GraphHostNotAllowedError} for any other host (SSRF), or on a
 * non-2xx / oversized response.
 *
 * Redirects are followed MANUALLY and each hop's target host is re-validated
 * against the allowlist BEFORE the next request is made — so an allowlisted Meta
 * host that 3xx-redirects to an attacker host can't be used to sidestep the guard
 * (review note). Capped at {@link MAX_REDIRECTS} hops.
 */
export async function fetchGraphMedia(
  rawUrl: string,
  opts: { token?: string; timeoutMs?: number; maxBytes?: number } & GraphDeps = {},
): Promise<FetchedMedia> {
  let currentUrl = assertAllowedMediaUrl(rawUrl).toString();
  const doFetch = opts.fetch ?? fetch;
  const headers: Record<string, string> = opts.token ? { Authorization: `Bearer ${opts.token}` } : {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    let res: Response | undefined;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      res = await doFetch(currentUrl, { headers, signal: controller.signal, redirect: "manual" });
      if (res.status < 300 || res.status >= 400) break;
      const location = res.headers.get("location");
      if (!location) throw new Error("redirect without a Location header");
      // Re-check the redirect TARGET before following it (SSRF guard per hop).
      currentUrl = assertAllowedMediaUrl(new URL(location, currentUrl).toString()).toString();
    }
    if (!res) throw new Error("no response");
    if (res.status >= 300 && res.status < 400) throw new Error("too many redirects");
    if (!res.ok) throw new Error(`media fetch failed: ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    if (buf.byteLength > maxBytes) throw new Error("media exceeds byte cap");
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    return { bytes: buf, contentType };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve a WhatsApp media id to its (allowlisted) download url via the Graph
 * API. WhatsApp webhooks deliver a media *id*, not a url. Returns null on any
 * failure (best-effort — the bot degrades to "couldn't process that").
 */
export async function resolveWhatsAppMediaUrl(
  mediaId: string,
  token: string,
  deps: GraphDeps = {},
): Promise<string | null> {
  const doFetch = deps.fetch ?? fetch;
  try {
    const res = await doFetch(`https://${GRAPH_HOST}/${GRAPH_VERSION}/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { url?: unknown };
    return typeof body.url === "string" ? body.url : null;
  } catch {
    return null;
  }
}

/**
 * Send a plain-text reply via the Graph Send API. Host is FIXED (no SSRF surface).
 * Best-effort: returns `false` on any failure so a dead endpoint never throws
 * onto the webhook/dispatch path. Messenger and WhatsApp have different shapes.
 */
export async function sendGraphMessage(
  input:
    | { channel: "MESSENGER"; recipientId: string; text: string; token: string }
    | { channel: "WHATSAPP"; phoneNumberId: string; recipientId: string; text: string; token: string },
  deps: GraphDeps = {},
): Promise<boolean> {
  const doFetch = deps.fetch ?? fetch;
  try {
    let url: string;
    let payload: unknown;
    if (input.channel === "MESSENGER") {
      url = `https://${GRAPH_HOST}/${GRAPH_VERSION}/me/messages`;
      payload = {
        messaging_type: "RESPONSE",
        recipient: { id: input.recipientId },
        message: { text: input.text },
      };
    } else {
      url = `https://${GRAPH_HOST}/${GRAPH_VERSION}/${encodeURIComponent(input.phoneNumberId)}/messages`;
      payload = {
        messaging_product: "whatsapp",
        to: input.recipientId,
        type: "text",
        text: { body: input.text },
      };
    }
    const res = await doFetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}
