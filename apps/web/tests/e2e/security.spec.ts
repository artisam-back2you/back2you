import { expect, test } from "@playwright/test";

import { DEMO, loginDemoAdmin, seedCreds } from "./helpers";

/**
 * Cross-cutting security smoke against the running app (SPEC §17.10; AGENT.md
 * §4/§5/§9). These assert the LIVE HTTP behaviour of the boundaries the unit
 * suites cover in isolation: auth fail-closed, CSRF same-origin, the login
 * lockout, upload validation, the SuperAdmin boundary, and no IDOR oracle.
 */

test("unauthenticated staff API is fail-closed (401)", async ({ request }) => {
  const res = await request.get(`/api/items`);
  expect(res.status()).toBe(401);
});

test("cross-origin mutation is rejected by the CSRF guard (403)", async ({ request }) => {
  const res = await request.post(`/api/items`, {
    headers: { Origin: "https://evil.example.com" },
    data: { name: "x", category: "y", foundAt: new Date().toISOString() },
  });
  expect(res.status()).toBe(403);
});

test("login lockout: repeated failures return 429", async ({ request }) => {
  // Use a throwaway username so we never lock the real `admin` account.
  const victim = `e2e-lockout-${Date.now().toString(36)}`;
  let sawLockout = false;
  for (let i = 0; i < 8; i++) {
    const res = await request.post(`/api/auth/login?t=${DEMO}`, {
      data: { username: victim, password: "definitely-wrong" },
    });
    if (res.status() === 429) {
      sawLockout = true;
      break;
    }
    expect(res.status(), "pre-lockout failures are a generic 401").toBe(401);
  }
  expect(sawLockout, "the per-username lockout should engage").toBe(true);
});

test("upload presign rejects a non-image content-type and oversized files (400)", async ({
  request,
}) => {
  await loginDemoAdmin(request);
  const badType = await request.post(`/api/uploads/presign`, {
    data: { contentType: "text/plain", size: 1024 },
  });
  expect(badType.status()).toBe(400);

  const oversized = await request.post(`/api/uploads/presign`, {
    data: { contentType: "image/png", size: 50 * 1024 * 1024 },
  });
  expect(oversized.status()).toBe(400);
});

test("a tenant Admin cannot reach the SuperAdmin API (403)", async ({ request }) => {
  await loginDemoAdmin(request);
  const res = await request.get(`/api/admin/tenants`);
  expect(res.status()).toBe(403);
});

test("a foreign/unknown item id yields 404, not a 200 leak or a 500", async ({ request }) => {
  await loginDemoAdmin(request);
  // Well-formed-looking but nonexistent id — the DAL returns NotFound, never a
  // cross-tenant existence oracle (the rigorous cross-tenant proof is the unit
  // suite, e.g. dal/scoped.test.ts).
  const res = await request.get(`/api/items/clnonexistentid0000000000`);
  expect(res.status()).toBe(404);
});

test("seed credentials are wired (guards against a misconfigured suite)", async ({ request }) => {
  expect(seedCreds.PASSWORD, "SEED_ADMIN_PASSWORD must be set").not.toBe("");
  await loginDemoAdmin(request);
});

test("security headers + CSP are present on responses (issue #19)", async ({ request }) => {
  const res = await request.get("/login");
  const h = res.headers();
  const csp = h["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/); // no inline scripts allowed
  expect(h["strict-transport-security"]).toContain("max-age=");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["permissions-policy"]).toContain("microphone=()");
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
  expect(h["cross-origin-resource-policy"]).toBe("same-origin");
  expect(h["x-dns-prefetch-control"]).toBe("off");
  expect(h["x-powered-by"]).toBeUndefined(); // poweredByHeader: false
});

test("a production error is a safe envelope — no stack / internals leak", async ({ request }) => {
  // Malformed JSON to a mutation endpoint → generic VALIDATION/INTERNAL envelope,
  // never a stack trace or internal detail (AGENT.md §15).
  const res = await request.post("/api/search/text?t=demo", {
    headers: { "content-type": "application/json" },
    data: "not-json-at-all" as unknown as object,
  });
  const body = await res.text();
  expect(body).not.toMatch(/\bat \/|\.ts:\d+|node_modules|stack/i);
  const json = JSON.parse(body) as { error?: { message?: string } };
  if (json.error) expect(json.error.message ?? "").not.toMatch(/node_modules|\.ts:/);
});
