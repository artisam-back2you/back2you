import "server-only";

import { prisma } from "@/server/db";
import { getRedis } from "@/server/rate-limit";

import { pingStorage } from "./storage";

/**
 * Readiness aggregation for the `/api/health` probe (issue #21; SPEC §10.8).
 *
 * Runs the DB / Redis / object-storage checks IN PARALLEL, each bounded by a
 * timeout so a single hung dependency can't hang the probe (which Railway polls
 * for zero-downtime cutover). Failures are collapsed to a SAFE category
 * (`timeout` / `unreachable`) — the raw error can carry a host or connection
 * string, so it is never surfaced. Each check has a `deps` seam for unit tests.
 */

export interface CheckResult {
  name: string;
  ok: boolean;
  latencyMs: number;
  error?: "timeout" | "unreachable";
}

export interface ReadinessResult {
  ok: boolean;
  checks: CheckResult[];
}

const DEFAULT_TIMEOUT_MS = 3000;

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

/** Never leak a raw dependency error (may contain host/creds) — categorize it. */
function safeCategory(err: unknown): "timeout" | "unreachable" {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("timeout") ? "timeout" : "unreachable";
}

async function runCheck(name: string, fn: () => Promise<unknown>, ms: number): Promise<CheckResult> {
  const start = Date.now();
  try {
    await withTimeout(Promise.resolve(fn()), ms);
    return { name, ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return { name, ok: false, latencyMs: Date.now() - start, error: safeCategory(err) };
  }
}

export interface HealthDeps {
  checkDb?: () => Promise<unknown>;
  checkRedis?: () => Promise<unknown>;
  checkStorage?: () => Promise<unknown>;
  timeoutMs?: number;
}

/** Run all readiness checks. `ok` is true only when every dependency responds. */
export async function checkReadiness(deps: HealthDeps = {}): Promise<ReadinessResult> {
  const ms = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const checkDb = deps.checkDb ?? (() => prisma.$queryRaw`SELECT 1`);
  const checkRedis = deps.checkRedis ?? (() => getRedis().ping());
  const checkStorage = deps.checkStorage ?? (() => pingStorage());

  const checks = await Promise.all([
    runCheck("database", checkDb, ms),
    runCheck("redis", checkRedis, ms),
    runCheck("storage", checkStorage, ms),
  ]);
  return { ok: checks.every((c) => c.ok), checks };
}
