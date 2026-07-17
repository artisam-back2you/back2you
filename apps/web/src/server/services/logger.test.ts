import { afterEach, describe, expect, it, vi } from "vitest";

import { logError, logInfo, redact } from "./logger";

afterEach(() => vi.restoreAllMocks());

describe("redact", () => {
  it("replaces secret-looking keys, recursively, keeping safe fields", () => {
    const out = redact({
      password: "hunter2",
      authorization: "Bearer abc",
      cookie: "sid=xyz",
      apiKey: "k",
      nested: { token: "t", sessionId: "s", category: "wallet" },
      list: [{ secret: "s" }, { ok: 1 }],
      area: "Library",
    }) as Record<string, unknown>;
    expect(out.password).toBe("[REDACTED]");
    expect(out.authorization).toBe("[REDACTED]");
    expect(out.cookie).toBe("[REDACTED]");
    expect(out.apiKey).toBe("[REDACTED]");
    const nested = out.nested as Record<string, unknown>;
    expect(nested.token).toBe("[REDACTED]");
    expect(nested.sessionId).toBe("[REDACTED]");
    expect(nested.category).toBe("wallet"); // safe field survives
    expect((out.list as Array<Record<string, unknown>>)[0]!.secret).toBe("[REDACTED]");
    expect(out.area).toBe("Library");
  });

  it("is cycle-safe and truncates very long strings", () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(() => redact(cyclic)).not.toThrow();
    const long = redact("x".repeat(1000)) as string;
    expect(long.length).toBeLessThan(1000);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("logError", () => {
  it("emits JSON with the message ONLY — never a stack", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("boom");
    logError("tag", err, { password: "secret", op: "x" });
    expect(spy).toHaveBeenCalledOnce();
    const line = JSON.parse(spy.mock.calls[0]![0] as string);
    expect(line).toMatchObject({ level: "error", tag: "tag", message: "boom" });
    expect(line.context.password).toBe("[REDACTED]");
    expect(line.context.op).toBe("x");
    // The stack must not appear anywhere in the emitted line.
    expect(JSON.stringify(line)).not.toContain("logger.test");
    expect(JSON.stringify(line)).not.toMatch(/\bat \b/);
  });

  it("stringifies a non-Error throwable", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("tag", "plain string failure");
    expect(JSON.parse(spy.mock.calls[0]![0] as string).message).toBe("plain string failure");
  });
});

describe("logInfo", () => {
  it("redacts context on info logs too", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logInfo("notifications", "chat queued", { contract: { token: "t", type: "claim.new" } });
    const line = JSON.parse(spy.mock.calls[0]![0] as string);
    expect(line.context.contract.token).toBe("[REDACTED]");
    expect(line.context.contract.type).toBe("claim.new");
  });
});
