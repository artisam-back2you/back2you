import { describe, expect, it } from "vitest";

import { checkReadiness } from "./health";

const ok = () => Promise.resolve("ok");
const fail = (msg: string) => () => Promise.reject(new Error(msg));

describe("checkReadiness", () => {
  it("is ready when every dependency responds", async () => {
    const r = await checkReadiness({ checkDb: ok, checkRedis: ok, checkStorage: ok });
    expect(r.ok).toBe(true);
    expect(r.checks.map((c) => c.name).sort()).toEqual(["database", "redis", "storage"]);
    expect(r.checks.every((c) => c.ok)).toBe(true);
  });

  it("is NOT ready if any single dependency is down", async () => {
    const r = await checkReadiness({ checkDb: ok, checkRedis: fail("ECONNREFUSED"), checkStorage: ok });
    expect(r.ok).toBe(false);
    const redis = r.checks.find((c) => c.name === "redis")!;
    expect(redis.ok).toBe(false);
    expect(redis.error).toBe("unreachable");
    // The other checks still report ok — the probe is per-dependency.
    expect(r.checks.find((c) => c.name === "database")!.ok).toBe(true);
  });

  it("bounds a hung dependency with a timeout", async () => {
    const hang = () => new Promise(() => {}); // never resolves
    const r = await checkReadiness({ checkDb: ok, checkRedis: ok, checkStorage: hang, timeoutMs: 20 });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.name === "storage")!.error).toBe("timeout");
  });

  it("never leaks a raw dependency error (host / connection string)", async () => {
    const leaky = fail("connect ECONNREFUSED postgres://user:s3cr3t@10.0.0.5:5432/db");
    const r = await checkReadiness({ checkDb: leaky, checkRedis: ok, checkStorage: ok });
    const serialized = JSON.stringify(r);
    expect(serialized).not.toContain("s3cr3t");
    expect(serialized).not.toContain("10.0.0.5");
    expect(r.checks.find((c) => c.name === "database")!.error).toBe("unreachable");
  });
});
