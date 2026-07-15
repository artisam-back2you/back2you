import { describe, expect, it } from "vitest";

import {
  generateCsrfToken,
  isRequestSameOrigin,
  verifyDoubleSubmit,
} from "./csrf";

/**
 * CSRF controls (SPEC §10, AGENT.md §5). Proves the same-origin core accepts
 * genuine same-origin requests and rejects forged cross-site ones, and that the
 * double-submit comparison is present-and-equal only.
 */

describe("isRequestSameOrigin()", () => {
  const host = "app.back2you.io";

  it("accepts a matching Origin (same host)", () => {
    expect(
      isRequestSameOrigin({
        origin: "https://app.back2you.io",
        host,
        secFetchSite: "same-origin",
      }),
    ).toBe(true);
  });

  it("accepts a matching Origin even when the host carries a port", () => {
    expect(
      isRequestSameOrigin({
        origin: "http://localhost:3000",
        host: "localhost:3000",
        secFetchSite: null,
      }),
    ).toBe(true);
  });

  it("rejects a foreign Origin (classic CSRF)", () => {
    expect(
      isRequestSameOrigin({
        origin: "https://evil.example.com",
        host,
        secFetchSite: null,
      }),
    ).toBe(false);
  });

  it("rejects a browser-attested cross-site request outright", () => {
    expect(
      isRequestSameOrigin({
        origin: "https://app.back2you.io",
        host,
        secFetchSite: "cross-site",
      }),
    ).toBe(false);
  });

  it("accepts an allow-listed origin (configured APP_URL) that differs from Host", () => {
    expect(
      isRequestSameOrigin({
        origin: "https://custom.tenant.com",
        host: "internal-host:3000",
        secFetchSite: null,
        allowedOrigins: ["https://custom.tenant.com"],
      }),
    ).toBe(true);
  });

  it("rejects a request with no Origin and no same-origin attestation", () => {
    expect(
      isRequestSameOrigin({ origin: null, host, secFetchSite: null }),
    ).toBe(false);
  });

  it("accepts no-Origin with an explicit same-origin Sec-Fetch-Site attestation", () => {
    expect(
      isRequestSameOrigin({ origin: null, host, secFetchSite: "same-origin" }),
    ).toBe(true);
  });
});

describe("verifyDoubleSubmit()", () => {
  it("accepts equal, present tokens", () => {
    const t = generateCsrfToken();
    expect(verifyDoubleSubmit(t, t)).toBe(true);
  });

  it("rejects mismatched tokens", () => {
    expect(verifyDoubleSubmit(generateCsrfToken(), generateCsrfToken())).toBe(
      false,
    );
  });

  it("rejects when either side is absent", () => {
    const t = generateCsrfToken();
    expect(verifyDoubleSubmit(null, t)).toBe(false);
    expect(verifyDoubleSubmit(t, undefined)).toBe(false);
    expect(verifyDoubleSubmit(null, null)).toBe(false);
  });

  it("generates distinct high-entropy tokens", () => {
    expect(generateCsrfToken()).not.toBe(generateCsrfToken());
    expect(generateCsrfToken().length).toBeGreaterThanOrEqual(42);
  });
});
