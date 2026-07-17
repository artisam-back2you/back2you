import { describe, expect, it } from "vitest";

import type { MaskedMatch } from "@/lib/search";

import {
  buildDeepLink,
  buildReplyText,
  handshakeChallenge,
  parseMessengerWebhook,
  parseWhatsAppWebhook,
} from "./meta";

const params = (o: Record<string, string>) => new URLSearchParams(o);

describe("handshakeChallenge", () => {
  it("echoes the challenge on a valid subscribe handshake", () => {
    const p = params({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "42" });
    expect(handshakeChallenge(p, "tok")).toBe("42");
  });
  it("rejects a wrong token, wrong mode, or missing expected token", () => {
    expect(handshakeChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42" }), "tok")).toBeNull();
    expect(handshakeChallenge(params({ "hub.mode": "unsubscribe", "hub.verify_token": "tok", "hub.challenge": "42" }), "tok")).toBeNull();
    expect(handshakeChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "42" }), null)).toBeNull();
  });
});

describe("parseMessengerWebhook", () => {
  it("parses a text message", () => {
    const out = parseMessengerWebhook({
      object: "page",
      entry: [{ id: "PAGE1", messaging: [{ sender: { id: "PSID9" }, message: { text: "my keys" } }] }],
    });
    expect(out).toEqual([
      { channel: "MESSENGER", routingId: "PAGE1", senderId: "PSID9", kind: "text", text: "my keys" },
    ]);
  });
  it("parses an image attachment with its CDN url", () => {
    const out = parseMessengerWebhook({
      object: "page",
      entry: [{ id: "PAGE1", messaging: [{ sender: { id: "PSID9" }, message: { attachments: [{ type: "image", payload: { url: "https://cdn.fbsbx.com/x.jpg" } }] } }] }],
    });
    expect(out[0]).toMatchObject({ kind: "image", mediaUrl: "https://cdn.fbsbx.com/x.jpg", routingId: "PAGE1" });
  });
  it("ignores echoes and rejects foreign/empty payloads", () => {
    expect(parseMessengerWebhook({ object: "page", entry: [{ id: "P", messaging: [{ sender: { id: "s" }, message: { is_echo: true, text: "hi" } }] }] })).toEqual([]);
    expect(parseMessengerWebhook({ object: "instagram", entry: [] })).toEqual([]);
    expect(parseMessengerWebhook(null)).toEqual([]);
    expect(parseMessengerWebhook({ object: "page", entry: [{ id: "P", messaging: [{ message: { text: "no sender" } }] }] })).toEqual([]);
  });
});

describe("parseWhatsAppWebhook", () => {
  it("parses a text message keyed by phone_number_id", () => {
    const out = parseWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [{ id: "WABA", changes: [{ value: { metadata: { phone_number_id: "PN1" }, messages: [{ from: "15551234", type: "text", text: { body: "wallet" } }] } }] }],
    });
    expect(out).toEqual([
      { channel: "WHATSAPP", routingId: "PN1", senderId: "15551234", kind: "text", text: "wallet" },
    ]);
  });
  it("parses an image message with a media id (no direct url)", () => {
    const out = parseWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [{ id: "WABA", changes: [{ value: { metadata: { phone_number_id: "PN1" }, messages: [{ from: "15551234", type: "image", image: { id: "MID7", mime_type: "image/jpeg" } }] } }] }],
    });
    expect(out[0]).toMatchObject({ kind: "image", mediaId: "MID7", mimeType: "image/jpeg", routingId: "PN1" });
    expect(out[0]).not.toHaveProperty("mediaUrl");
  });
  it("marks non-text/image types unsupported and rejects foreign payloads", () => {
    const out = parseWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [{ id: "W", changes: [{ value: { metadata: { phone_number_id: "PN1" }, messages: [{ from: "1", type: "sticker" }] } }] }],
    });
    expect(out[0]?.kind).toBe("unsupported");
    expect(parseWhatsAppWebhook({ object: "page", entry: [] })).toEqual([]);
  });
});

describe("buildDeepLink", () => {
  it("builds a claim link for a ref and a search link otherwise", () => {
    expect(buildDeepLink("https://app.test/", "demo", "M-ABC1234")).toBe("https://app.test/claim/M-ABC1234?t=demo");
    expect(buildDeepLink("https://app.test", null)).toBe("https://app.test/search");
  });
});

describe("buildReplyText", () => {
  const match: MaskedMatch = { ref: "M-ABC1234", confidence: "likely", similarity: 0.9, category: "Wallet", area: "Library", foundAt: "2026-07-15" };
  const FORBIDDEN = ["name", "photo", "photoUrl", "room", "contact", "claimant"];

  it("lists masked matches with claim links and leaks no PII", () => {
    const text = buildReplyText([match], { base: "https://app.test", tenantSlug: "demo" });
    expect(text).toContain("Wallet");
    expect(text).toContain("likely match");
    expect(text).toContain("https://app.test/claim/M-ABC1234?t=demo");
    for (const f of FORBIDDEN) expect(text.toLowerCase()).not.toContain(f);
  });
  it("handles the no-match and degraded cases with a search link", () => {
    expect(buildReplyText([], { base: "https://app.test", tenantSlug: "demo" })).toContain("/search?t=demo");
    expect(buildReplyText([match], { base: "https://app.test", tenantSlug: "demo", degraded: true })).toContain("couldn't process");
  });
  it("caps the number of matches shown", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...match, ref: `M-${i}` }));
    const text = buildReplyText(many, { base: "https://app.test", tenantSlug: null, maxItems: 2 });
    expect(text).toContain("showing 2");
    expect((text.match(/\/claim\//g) ?? []).length).toBe(2);
  });
});
