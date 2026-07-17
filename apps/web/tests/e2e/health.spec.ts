import { expect, test } from "@playwright/test";

/**
 * Health probes (issue #21). Runs against the real migrated+seeded stack, so the
 * readiness probe actually exercises DB + Redis + storage connectivity — this is
 * what Railway polls as `healthcheckPath` for zero-downtime cutover.
 */

test("liveness probe is always 200 (process-up only)", async ({ request }) => {
  const res = await request.get("/api/health/live");
  expect(res.status()).toBe(200);
  expect((await res.json()).data.status).toBe("ok");
});

test("readiness probe reports every dependency healthy against the live stack", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  const data = (await res.json()).data as {
    status: string;
    checks: Array<{ name: string; ok: boolean }>;
  };
  expect(data.status).toBe("ok");
  expect(data.checks.map((c) => c.name).sort()).toEqual(["database", "redis", "storage"]);
  expect(data.checks.every((c) => c.ok)).toBe(true);
  // The probe response must never carry a secret / connection string.
  expect(JSON.stringify(data)).not.toMatch(/postgres:\/\/|minioadmin|password/i);
});
