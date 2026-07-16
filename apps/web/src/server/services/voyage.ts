import "server-only";

import { env } from "@/lib/env";

/**
 * Voyage multimodal embeddings client (SPEC §6, AGENT.md §8; issue #9).
 *
 * The single source of truth for turning an image or a text query into a
 * 1024-dim vector. Correctness rules enforced HERE so search can never silently
 * break:
 *   - index photos with `input_type="document"`, embed queries with
 *     `input_type="query"` (the caller passes which);
 *   - the returned dimension MUST equal `VOYAGE_EMBED_DIM` (1024) — a mismatch
 *     throws rather than writing a poisoned vector into the shared index;
 *   - external call is wrapped with a timeout + bounded exponential backoff on
 *     transient (429 / 5xx / network) failures.
 *
 * The API key is server-only (never bundled). When it is UNSET the client throws
 * `VoyageNotConfiguredError` so callers can degrade gracefully (indexing leaves
 * `embeddedAt = null` and retries later; search returns "no confident match")
 * instead of crashing.
 */

const ENDPOINT = "https://api.voyageai.com/v1/multimodalembeddings";
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_ATTEMPTS = 3;

export type VoyageInputType = "document" | "query";

/** Raised when no `VOYAGE_API_KEY` is configured — a soft, expected condition. */
export class VoyageNotConfiguredError extends Error {
  readonly code = "VOYAGE_NOT_CONFIGURED";
  constructor() {
    super("Voyage API key is not configured.");
    this.name = "VoyageNotConfiguredError";
  }
}

/** Raised when Voyage returns a vector whose dimension != the configured dim. */
export class VoyageDimensionError extends Error {
  readonly code = "VOYAGE_DIMENSION_MISMATCH";
  constructor(got: number, expected: number) {
    super(`Voyage returned a ${got}-dim vector; expected ${expected}.`);
    this.name = "VoyageDimensionError";
  }
}

/** Raised after retries are exhausted or on a non-retryable API error. */
export class VoyageRequestError extends Error {
  readonly code = "VOYAGE_REQUEST_FAILED";
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "VoyageRequestError";
    this.status = status;
  }
}

/** One multimodal content part: an image (base64) or a text string. */
type ContentPart =
  | { type: "image_base64"; image_base64: string }
  | { type: "text"; text: string };

/** Injectable dependencies (test seam). */
export interface VoyageDeps {
  fetch?: typeof fetch;
  apiKey?: string | undefined;
  model?: string;
  dim?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  /** Backoff sleeper — overridden with a no-op in tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Is this HTTP status worth retrying? (rate-limit + transient server errors) */
function isRetryable(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

/**
 * Core call: embed ONE multimodal input (image and/or text parts) and return its
 * vector. Validates the dimension. Retries transient failures with backoff.
 */
async function embedContent(
  content: ContentPart[],
  inputType: VoyageInputType,
  deps: VoyageDeps = {},
): Promise<number[]> {
  const apiKey = deps.apiKey ?? env.VOYAGE_API_KEY;
  if (!apiKey) throw new VoyageNotConfiguredError();

  const model = deps.model ?? env.VOYAGE_EMBED_MODEL;
  const dim = deps.dim ?? env.VOYAGE_EMBED_DIM;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;

  const body = JSON.stringify({
    inputs: [{ content }],
    model,
    input_type: inputType,
  });

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        // Retry transient statuses; fail fast on 4xx (bad request / auth).
        if (isRetryable(res.status) && attempt < maxAttempts) {
          const retryAfter = Number(res.headers.get("retry-after")) || 0;
          await sleep(retryAfter * 1000 || backoffMs(attempt));
          continue;
        }
        throw new VoyageRequestError(
          `Voyage embed failed (HTTP ${res.status}).`,
          res.status,
        );
      }

      const json = (await res.json()) as {
        data?: Array<{ embedding?: number[] }>;
      };
      const vector = json.data?.[0]?.embedding;
      if (!Array.isArray(vector)) {
        throw new VoyageRequestError("Voyage response had no embedding.");
      }
      if (vector.length !== dim) {
        throw new VoyageDimensionError(vector.length, dim);
      }
      return vector;
    } catch (err) {
      lastError = err;
      // Never retry a dimension mismatch or a definitive request error.
      if (
        err instanceof VoyageDimensionError ||
        err instanceof VoyageRequestError
      ) {
        throw err;
      }
      // Network error / abort — retry with backoff if attempts remain.
      if (attempt < maxAttempts) {
        await sleep(backoffMs(attempt));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new VoyageRequestError(
    `Voyage embed failed after ${maxAttempts} attempts: ${
      lastError instanceof Error ? lastError.message : "unknown error"
    }`,
  );
}

/** Exponential backoff with jitter: ~250ms, 500ms, 1s … (index varies by attempt). */
function backoffMs(attempt: number): number {
  const base = 250 * 2 ** (attempt - 1);
  return base + (attempt * 37) % 100; // deterministic pseudo-jitter (no Math.random)
}

function toDataUri(bytes: Uint8Array, contentType: string): string {
  const b64 = Buffer.from(bytes).toString("base64");
  return `data:${contentType};base64,${b64}`;
}

/** Embed an image (bytes) as a `document` (indexing) or `query` (search). */
export async function embedImage(
  bytes: Uint8Array,
  contentType: string,
  inputType: VoyageInputType,
  deps?: VoyageDeps,
): Promise<number[]> {
  return embedContent(
    [{ type: "image_base64", image_base64: toDataUri(bytes, contentType) }],
    inputType,
    deps,
  );
}

/** Embed a text string (used for the semantic half of hybrid text search). */
export async function embedText(
  text: string,
  inputType: VoyageInputType,
  deps?: VoyageDeps,
): Promise<number[]> {
  return embedContent([{ type: "text", text }], inputType, deps);
}

/** True when a Voyage key is configured (callers skip embedding when false). */
export function isVoyageConfigured(deps?: VoyageDeps): boolean {
  return Boolean(deps?.apiKey ?? env.VOYAGE_API_KEY);
}
