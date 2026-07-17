import { createHmac } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { makeFakePrisma } from "@/test-support/fake-prisma";

import { handleWebhookEvent, handleWebhookVerification } from "./meta-webhook";
import type { MessengerDeps } from "./messenger";

const APP_SECRET = "app-secret";
const sign = (body: string) => `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}`;

function messengerDeps(): MessengerDeps {
  const fake = makeFakePrisma();
  fake.tenant.rows.push({ id: "t1", slug: "demo", disabledAt: null, settings: { meta: { pageId: "PAGE1", encryptedPageToken: "ENC" } } } as never);
  return {
    prisma: fake as unknown as PrismaClient,
    decrypt: () => "TOKEN",
    rateLimit: async () => ({ allowed: true, retryAfterMs: 0 }),
    searchByText: (async () => ({ matches: [], degraded: false })) as never,
    sendMessage: (async () => true) as never,
    baseUrl: "https://app.test",
  };
}

describe("handleWebhookVerification", () => {
  it("echoes the challenge on a matching verify token", () => {
    const p = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "vt", "hub.challenge": "99" });
    expect(handleWebhookVerification(p, "vt")).toEqual({ status: 200, body: "99" });
  });
  it("rejects a mismatched token", () => {
    const p = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "99" });
    expect(handleWebhookVerification(p, "vt").status).toBe(403);
  });
});

describe("handleWebhookEvent", () => {
  const body = JSON.stringify({
    object: "page",
    entry: [{ id: "PAGE1", messaging: [{ sender: { id: "PSID" }, message: { text: "hi" } }] }],
  });

  it("rejects a bad or missing signature (401) WITHOUT processing", async () => {
    const searchByText = vi.fn(async () => ({ matches: [], degraded: false }));
    const deps = { ...messengerDeps(), searchByText: searchByText as never };
    expect((await handleWebhookEvent("MESSENGER", body, "sha256=deadbeef", { appSecret: APP_SECRET, deps })).status).toBe(401);
    expect((await handleWebhookEvent("MESSENGER", body, null, { appSecret: APP_SECRET, deps })).status).toBe(401);
    expect(searchByText).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON even with a valid signature (400)", async () => {
    const bad = "{not json";
    const res = await handleWebhookEvent("MESSENGER", bad, sign(bad), { appSecret: APP_SECRET, deps: messengerDeps() });
    expect(res.status).toBe(400);
  });

  it("processes a valid, correctly-signed event (200)", async () => {
    const searchByText = vi.fn(async () => ({ matches: [], degraded: false }));
    const deps = { ...messengerDeps(), searchByText: searchByText as never };
    const res = await handleWebhookEvent("MESSENGER", body, sign(body), { appSecret: APP_SECRET, deps });
    expect(res.status).toBe(200);
    expect(res.outcomes?.[0]).toMatchObject({ action: "searched" });
    expect(searchByText).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", text: "hi", channel: "MESSENGER" }));
  });
});
