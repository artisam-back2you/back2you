import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { MaskedMatch } from "@/lib/search";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { hashExternalId } from "./crypto";
import {
  handleIncomingMessage,
  resolveOrCreateMessengerIdentity,
  resolveTenantByMetaRoute,
  type MessengerDeps,
} from "./messenger";

const asPrisma = (f: ReturnType<typeof makeFakePrisma>) => f as unknown as PrismaClient;

const MATCH: MaskedMatch = {
  ref: "M-ABC1234",
  confidence: "likely",
  similarity: 0.9,
  category: "Wallet",
  area: "Library",
  foundAt: "2026-07-15",
};

function seedTenant() {
  const fake = makeFakePrisma();
  fake.tenant.rows.push({
    id: "t1",
    slug: "demo",
    disabledAt: null,
    settings: { meta: { pageId: "PAGE1", phoneNumberId: "PN1", encryptedPageToken: "ENC_PAGE", encryptedWaToken: "ENC_WA" } },
  } as never);
  return fake;
}

function baseDeps(fake: ReturnType<typeof makeFakePrisma>, over: Partial<MessengerDeps> = {}): MessengerDeps {
  return {
    prisma: asPrisma(fake),
    decrypt: (e) => (e === "ENC_PAGE" ? "PAGETOKEN" : e === "ENC_WA" ? "WATOKEN" : e),
    rateLimit: async () => ({ allowed: true, retryAfterMs: 0 }),
    baseUrl: "https://app.test",
    ...over,
  };
}

describe("resolveTenantByMetaRoute", () => {
  it("routes a Page ID to its tenant and decrypts the send token", async () => {
    const fake = seedTenant();
    const t = await resolveTenantByMetaRoute("MESSENGER", "PAGE1", baseDeps(fake));
    expect(t).toMatchObject({ id: "t1", slug: "demo", pageToken: "PAGETOKEN" });
  });
  it("returns null for an unknown routing id", async () => {
    const fake = seedTenant();
    expect(await resolveTenantByMetaRoute("MESSENGER", "NOPE", baseDeps(fake))).toBeNull();
  });
});

describe("resolveOrCreateMessengerIdentity — stores only the HASH", () => {
  it("persists the channel-scoped hash, never the raw sender id", async () => {
    const fake = seedTenant();
    await resolveOrCreateMessengerIdentity("MESSENGER", "PSID_RAW", "t1", baseDeps(fake));
    const row = fake.messengerIdentity.rows[0] as unknown as { externalId: string; tenantId: string };
    expect(row.externalId).toBe(hashExternalId("MESSENGER", "PSID_RAW"));
    expect(row.externalId).not.toBe("PSID_RAW");
    expect(row.tenantId).toBe("t1");
  });
});

describe("handleIncomingMessage — text flow", () => {
  it("searches the routed tenant and replies with masked matches + a deep link", async () => {
    const fake = seedTenant();
    const searchByText = vi.fn(async () => ({ matches: [MATCH], degraded: false }));
    const sendMessage = vi.fn(async () => true);
    const deps = baseDeps(fake, { searchByText: searchByText as never, sendMessage: sendMessage as never });

    const outcome = await handleIncomingMessage(
      { channel: "MESSENGER", routingId: "PAGE1", senderId: "PSID_RAW", kind: "text", text: "lost wallet" },
      deps,
    );

    expect(outcome).toEqual({ action: "searched", matchCount: 1, degraded: false, sent: true });
    expect(searchByText).toHaveBeenCalledWith({ tenantId: "t1", text: "lost wallet", channel: "MESSENGER", userId: null });
    const sendArg = (sendMessage.mock.calls[0] as unknown as unknown[])[0] as { recipientId: string; text: string; token: string };
    expect(sendArg).toMatchObject({ recipientId: "PSID_RAW", token: "PAGETOKEN" });
    expect(sendArg.text).toContain("https://app.test/claim/M-ABC1234?t=demo");
    // Privacy: the stored identity is the HASH, not the raw PSID.
    expect((fake.messengerIdentity.rows[0] as unknown as { externalId: string }).externalId).toBe(hashExternalId("MESSENGER", "PSID_RAW"));
  });

  it("does not send when the sender is rate-limited", async () => {
    const fake = seedTenant();
    const sendMessage = vi.fn(async () => true);
    const deps = baseDeps(fake, { rateLimit: async () => ({ allowed: false, retryAfterMs: 1000 }), sendMessage: sendMessage as never });
    const outcome = await handleIncomingMessage(
      { channel: "MESSENGER", routingId: "PAGE1", senderId: "P", kind: "text", text: "x" },
      deps,
    );
    expect(outcome).toEqual({ action: "rate_limited" });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("returns no_tenant when the routing id is unknown", async () => {
    const fake = seedTenant();
    const outcome = await handleIncomingMessage(
      { channel: "MESSENGER", routingId: "UNKNOWN", senderId: "P", kind: "text", text: "x" },
      baseDeps(fake),
    );
    expect(outcome).toEqual({ action: "no_tenant" });
  });
});

describe("handleIncomingMessage — image flow", () => {
  it("fetches media (SSRF-guarded) and runs image search", async () => {
    const fake = seedTenant();
    const fetchMedia = vi.fn(async () => ({ bytes: new Uint8Array([1, 2]), contentType: "image/jpeg" }));
    const searchByImage = vi.fn(async () => ({ matches: [MATCH], degraded: false }));
    const sendMessage = vi.fn(async () => true);
    const deps = baseDeps(fake, {
      fetchMedia: fetchMedia as never,
      searchByImage: searchByImage as never,
      sendMessage: sendMessage as never,
    });
    const outcome = await handleIncomingMessage(
      { channel: "MESSENGER", routingId: "PAGE1", senderId: "P", kind: "image", mediaUrl: "https://lookaside.fbsbx.com/x.jpg" },
      deps,
    );
    expect(outcome).toMatchObject({ action: "searched", matchCount: 1, sent: true });
    expect(searchByImage).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", channel: "MESSENGER" }));
  });

  it("degrades gracefully when media fetch fails (e.g. SSRF rejection)", async () => {
    const fake = seedTenant();
    const fetchMedia = vi.fn(async () => {
      throw new Error("host not allowed");
    });
    const sendMessage = vi.fn(async () => true);
    const deps = baseDeps(fake, { fetchMedia: fetchMedia as never, sendMessage: sendMessage as never });
    const outcome = await handleIncomingMessage(
      { channel: "MESSENGER", routingId: "PAGE1", senderId: "P", kind: "image", mediaUrl: "https://evil.com/x.jpg" },
      deps,
    );
    expect(outcome).toMatchObject({ action: "searched", degraded: true, sent: true });
    const text = ((sendMessage.mock.calls[0] as unknown as unknown[])[0] as { text: string }).text;
    expect(text).toContain("couldn't process");
  });
});
