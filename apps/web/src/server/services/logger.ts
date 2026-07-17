import "server-only";

/**
 * Structured, redacting server logger (issue #19; AGENT.md §15).
 *
 * Deliberately NOT pino — a small, fully-controllable redactor achieves the same
 * requirement without a new dependency: secrets/PII are never emitted, and error
 * logs carry the message ONLY (never a stack or the raw error object, so
 * internals can't leak into logs the way they must never leak into responses).
 * Emits one JSON line per event so it's greppable in CI / aggregators.
 *
 * Redaction is by KEY name: any field whose key looks like a credential
 * (password/secret/token/authorization/cookie/api-key/credential/embedding/
 * signature/session) has its value replaced with `[REDACTED]`, recursively.
 */

const SECRET_KEY =
  /(pass(word)?|secret|token|authorization|\bauth\b|cookie|api[-_]?key|credential|embedding|signature|session|private[-_]?key)/i;
const MAX_STRING = 512;
const MAX_DEPTH = 5;

/** Recursively redact secret-looking fields. Total + cycle-safe. */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[Object]";
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) ? "[REDACTED]" : redact(v, depth + 1, seen);
  }
  return out;
}

type Level = "info" | "warn" | "error";

function emit(level: Level, tag: string, message: string, context?: Record<string, unknown>): void {
  const line = JSON.stringify({
    level,
    tag,
    message,
    ...(context ? { context: redact(context) } : {}),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

/** Log an error by MESSAGE only — never the stack or raw error (AGENT.md §15). */
export function logError(tag: string, err: unknown, context?: Record<string, unknown>): void {
  emit("error", tag, err instanceof Error ? err.message : String(err), context);
}

export function logWarn(tag: string, message: string, context?: Record<string, unknown>): void {
  emit("warn", tag, message, context);
}

export function logInfo(tag: string, message: string, context?: Record<string, unknown>): void {
  emit("info", tag, message, context);
}
