import { describe, expect, it } from "vitest";

import {
  buildContentSecurityPolicy,
  MAP_PROVIDER_HOSTS,
  SECURITY_HEADERS,
} from "./csp";

describe("Content-Security-Policy", () => {
  const csp = buildContentSecurityPolicy();

  it("locks the dangerous directives down", () => {
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("keeps script-src on 'self' with NO unsafe-inline/eval", () => {
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toContain("unsafe-eval");
  });

  it("is in lockstep with the map provider hosts (no drift)", () => {
    // Every provider host the map style can hit must be allowed in BOTH
    // connect-src and img-src — this is what the shared constant guarantees.
    const connect = csp.match(/connect-src ([^;]*)/)?.[1] ?? "";
    const img = csp.match(/img-src ([^;]*)/)?.[1] ?? "";
    for (const host of Object.values(MAP_PROVIDER_HOSTS)) {
      expect(connect).toContain(host);
      expect(img).toContain(host);
    }
  });
});

describe("SECURITY_HEADERS", () => {
  const byKey = Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value]));

  it("includes the cross-origin isolation + hardening headers", () => {
    expect(byKey["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(byKey["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(byKey["X-DNS-Prefetch-Control"]).toBe("off");
  });

  it("keeps the baseline headers", () => {
    expect(byKey["Strict-Transport-Security"]).toContain("max-age=");
    expect(byKey["Strict-Transport-Security"]).toContain("includeSubDomains");
    expect(byKey["X-Content-Type-Options"]).toBe("nosniff");
    expect(byKey["X-Frame-Options"]).toBe("DENY");
    expect(byKey["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(byKey["Permissions-Policy"]).toContain("microphone=()");
    expect(byKey["Content-Security-Policy"]).toBe(buildContentSecurityPolicy());
  });
});
