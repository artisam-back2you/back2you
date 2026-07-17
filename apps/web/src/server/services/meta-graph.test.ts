import { describe, expect, it, vi } from "vitest";

import {
  assertAllowedMediaUrl,
  fetchGraphMedia,
  GraphHostNotAllowedError,
  isAllowedGraphHost,
  resolveWhatsAppMediaUrl,
  sendGraphMessage,
} from "./meta-graph";

function fakeResponse(body: Uint8Array | object, init?: { ok?: boolean; status?: number; contentType?: string; location?: string }) {
  const isBytes = body instanceof Uint8Array;
  return {
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    headers: {
      get: (k: string) => {
        const key = k.toLowerCase();
        if (key === "content-type") return init?.contentType ?? (isBytes ? "image/jpeg" : "application/json");
        if (key === "location") return init?.location ?? null;
        return null;
      },
    },
    arrayBuffer: async () => (isBytes ? (body as Uint8Array).buffer : new ArrayBuffer(0)),
    json: async () => body,
  } as unknown as Response;
}

describe("SSRF host allowlist", () => {
  it("allows only Meta media hosts", () => {
    expect(isAllowedGraphHost("lookaside.fbsbx.com")).toBe(true);
    expect(isAllowedGraphHost("scontent-lax3-1.xx.fbcdn.net")).toBe(true);
    expect(isAllowedGraphHost("graph.facebook.com")).toBe(true);
    expect(isAllowedGraphHost("evil.com")).toBe(false);
    expect(isAllowedGraphHost("fbcdn.net.evil.com")).toBe(false);
    expect(isAllowedGraphHost("169.254.169.254")).toBe(false); // cloud metadata SSRF target
  });

  it("assertAllowedMediaUrl rejects non-https and non-allowlisted hosts", () => {
    expect(assertAllowedMediaUrl("https://lookaside.fbsbx.com/x.jpg").hostname).toBe("lookaside.fbsbx.com");
    expect(() => assertAllowedMediaUrl("http://lookaside.fbsbx.com/x.jpg")).toThrow(GraphHostNotAllowedError);
    expect(() => assertAllowedMediaUrl("https://evil.com/x.jpg")).toThrow(GraphHostNotAllowedError);
    expect(() => assertAllowedMediaUrl("not a url")).toThrow(GraphHostNotAllowedError);
  });
});

describe("fetchGraphMedia", () => {
  it("refuses a non-allowlisted host WITHOUT fetching (SSRF)", async () => {
    const fetch = vi.fn();
    await expect(fetchGraphMedia("https://evil.com/x.jpg", { fetch })).rejects.toBeInstanceOf(GraphHostNotAllowedError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns bytes + content-type from an allowlisted host", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fetch = vi.fn(async () => fakeResponse(bytes, { contentType: "image/png" }));
    const out = await fetchGraphMedia("https://lookaside.fbsbx.com/x.png", { fetch, token: "t" });
    expect(out.contentType).toBe("image/png");
    expect(out.bytes.byteLength).toBe(3);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("enforces the byte cap", async () => {
    const big = new Uint8Array(100);
    const fetch = vi.fn(async () => fakeResponse(big));
    await expect(fetchGraphMedia("https://lookaside.fbsbx.com/x.jpg", { fetch, maxBytes: 10 })).rejects.toThrow(/byte cap/);
  });

  it("follows a redirect to another ALLOWLISTED host (manual, re-validated)", async () => {
    const bytes = new Uint8Array([9]);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(fakeResponse({}, { status: 302, location: "https://scontent.xx.fbcdn.net/real.jpg" }))
      .mockResolvedValueOnce(fakeResponse(bytes, { contentType: "image/jpeg" }));
    const out = await fetchGraphMedia("https://lookaside.fbsbx.com/x.jpg", { fetch });
    expect(out.bytes.byteLength).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    // Manual redirect handling — the SDK must not auto-follow.
    expect((fetch.mock.calls[0]![1] as RequestInit).redirect).toBe("manual");
  });

  it("REFUSES a redirect to a non-allowlisted host and does NOT request it (SSRF)", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(fakeResponse({}, { status: 302, location: "https://evil.com/x.jpg" }));
    await expect(fetchGraphMedia("https://lookaside.fbsbx.com/x.jpg", { fetch })).rejects.toBeInstanceOf(GraphHostNotAllowedError);
    expect(fetch).toHaveBeenCalledTimes(1); // the redirect target was never fetched
  });
});

describe("sendGraphMessage", () => {
  it("builds the Messenger Send API request", async () => {
    const fetch = vi.fn(async () => fakeResponse({}, { ok: true }));
    const ok = await sendGraphMessage({ channel: "MESSENGER", recipientId: "PSID", text: "hi", token: "TK" }, { fetch });
    expect(ok).toBe(true);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/me/messages");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ recipient: { id: "PSID" }, message: { text: "hi" } });
    expect(init.headers).toMatchObject({ Authorization: "Bearer TK" });
  });

  it("builds the WhatsApp Send API request keyed by phone_number_id", async () => {
    const fetch = vi.fn(async () => fakeResponse({}, { ok: true }));
    await sendGraphMessage({ channel: "WHATSAPP", phoneNumberId: "PN1", recipientId: "155512", text: "hi", token: "TK" }, { fetch });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/PN1/messages");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: "155512", type: "text", text: { body: "hi" } });
  });

  it("is best-effort: returns false when the send throws", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await sendGraphMessage({ channel: "MESSENGER", recipientId: "P", text: "x", token: "T" }, { fetch })).toBe(false);
  });
});

describe("resolveWhatsAppMediaUrl", () => {
  it("returns the url from the Graph media lookup", async () => {
    const fetch = vi.fn(async () => fakeResponse({ url: "https://lookaside.fbsbx.com/m/abc" }));
    expect(await resolveWhatsAppMediaUrl("MID", "TK", { fetch })).toBe("https://lookaside.fbsbx.com/m/abc");
  });
  it("returns null on failure", async () => {
    const fetch = vi.fn(async () => fakeResponse({}, { ok: false, status: 404 }));
    expect(await resolveWhatsAppMediaUrl("MID", "TK", { fetch })).toBeNull();
  });
});
