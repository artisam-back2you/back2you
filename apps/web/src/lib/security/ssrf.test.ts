import { describe, expect, it } from "vitest";

import { assertAllowedHttpUrl, BlockedUrlError, isPrivateHostname } from "./ssrf";

describe("isPrivateHostname", () => {
  it("flags loopback / private / link-local literals", () => {
    for (const h of ["localhost", "app.localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.169.254", "0.0.0.0", "::1"]) {
      expect(isPrivateHostname(h), h).toBe(true);
    }
  });
  it("passes public hostnames", () => {
    for (const h of ["graph.facebook.com", "api.maptiler.com", "example.com", "8.8.8.8", "172.15.0.1", "172.32.0.1"]) {
      expect(isPrivateHostname(h), h).toBe(false);
    }
  });
});

describe("assertAllowedHttpUrl", () => {
  const allow = ["graph.facebook.com", "api.maptiler.com"];

  it("allows an https URL on an allowlisted host (and subdomains)", () => {
    expect(assertAllowedHttpUrl("https://graph.facebook.com/v20.0/x", allow).hostname).toBe("graph.facebook.com");
    expect(assertAllowedHttpUrl("https://cdn.api.maptiler.com/tiles", allow).hostname).toBe("cdn.api.maptiler.com");
  });

  it("blocks the cloud-metadata IP even if it were allowlisted", () => {
    expect(() => assertAllowedHttpUrl("https://169.254.169.254/latest/meta-data", ["169.254.169.254"])).toThrow(BlockedUrlError);
  });

  it("blocks non-https, non-allowlisted hosts, and unparseable URLs", () => {
    expect(() => assertAllowedHttpUrl("http://graph.facebook.com/x", allow)).toThrow(/non-https/);
    expect(() => assertAllowedHttpUrl("https://evil.com/x", allow)).toThrow(/allowlist/);
    expect(() => assertAllowedHttpUrl("https://notgraph.facebook.com.evil.com/x", allow)).toThrow(BlockedUrlError);
    expect(() => assertAllowedHttpUrl("not a url", allow)).toThrow(/unparseable/);
  });
});
