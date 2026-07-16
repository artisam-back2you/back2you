import { describe, expect, it, vi } from "vitest";

import {
  VoyageDimensionError,
  VoyageNotConfiguredError,
  VoyageRequestError,
  embedImage,
  embedText,
  isVoyageConfigured,
} from "./voyage";

/**
 * Voyage client (issue #9): dimension enforcement, retry/backoff on transient
 * failures, fail-fast on 4xx, and the not-configured soft error.
 */

function res(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

const noSleep = async () => {};
const bytes = new Uint8Array([1, 2, 3, 4]);

describe("isVoyageConfigured", () => {
  it("is false with no key (test env has none) and true when injected", () => {
    expect(isVoyageConfigured()).toBe(false);
    expect(isVoyageConfigured({ apiKey: "k" })).toBe(true);
  });
});

describe("embedImage / embedText — success", () => {
  it("returns the vector and sends input_type=document for indexing", async () => {
    const fetchMock = vi.fn(async () =>
      res(200, { data: [{ embedding: [0.1, 0.2, 0.3] }] }),
    );
    const vec = await embedImage(bytes, "image/jpeg", "document", {
      apiKey: "k",
      dim: 3,
      fetch: fetchMock,
      sleep: noSleep,
    });
    expect(vec).toEqual([0.1, 0.2, 0.3]);
    const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init[1].body as string);
    expect(body.input_type).toBe("document");
    expect(body.inputs[0].content[0].type).toBe("image_base64");
  });

  it("embedText sends input_type=query for a search", async () => {
    const fetchMock = vi.fn(async () =>
      res(200, { data: [{ embedding: [1, 1, 1] }] }),
    );
    await embedText("blue backpack", "query", {
      apiKey: "k",
      dim: 3,
      fetch: fetchMock,
      sleep: noSleep,
    });
    const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init[1].body as string);
    expect(body.input_type).toBe("query");
    expect(body.inputs[0].content[0]).toEqual({ type: "text", text: "blue backpack" });
  });
});

describe("dimension enforcement (correctness rule)", () => {
  it("throws VoyageDimensionError when the returned dim != configured dim", async () => {
    const fetchMock = vi.fn(async () => res(200, { data: [{ embedding: [1, 2] }] }));
    await expect(
      embedImage(bytes, "image/png", "document", {
        apiKey: "k",
        dim: 3,
        fetch: fetchMock,
        sleep: noSleep,
      }),
    ).rejects.toBeInstanceOf(VoyageDimensionError);
    expect(fetchMock).toHaveBeenCalledTimes(1); // never retried
  });
});

describe("retry / backoff", () => {
  it("retries transient 5xx then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(res(503, {}))
      .mockResolvedValueOnce(res(500, {}))
      .mockResolvedValueOnce(res(200, { data: [{ embedding: [1, 2, 3] }] }));
    const vec = await embedText("x", "query", {
      apiKey: "k",
      dim: 3,
      fetch: fetchMock,
      sleep: noSleep,
      maxAttempts: 3,
    });
    expect(vec).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("fails fast (no retry) on a 4xx", async () => {
    const fetchMock = vi.fn(async () => res(400, { error: "bad" }));
    await expect(
      embedText("x", "query", { apiKey: "k", dim: 3, fetch: fetchMock, sleep: noSleep }),
    ).rejects.toBeInstanceOf(VoyageRequestError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a network error then gives up as VoyageRequestError", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    await expect(
      embedText("x", "query", {
        apiKey: "k",
        dim: 3,
        fetch: fetchMock,
        sleep: noSleep,
        maxAttempts: 2,
      }),
    ).rejects.toBeInstanceOf(VoyageRequestError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("not configured", () => {
  it("throws VoyageNotConfiguredError and never calls fetch", async () => {
    const fetchMock = vi.fn();
    await expect(
      embedText("x", "query", { fetch: fetchMock, sleep: noSleep }),
    ).rejects.toBeInstanceOf(VoyageNotConfiguredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
