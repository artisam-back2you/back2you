import "server-only";

import { env } from "@/lib/env";
import { handshakeChallenge, type ChatChannel } from "@/lib/meta";

import { verifyMetaSignature } from "./crypto";
import { processWebhook, type HandleOutcome, type MessengerDeps } from "./messenger";

/**
 * Transport-agnostic Meta webhook handling (issue #14; SPEC §10.7, §11). The
 * routes are thin wrappers over these — keeping the handshake + signature-gate
 * logic in one server-only, unit-testable place. Signature verify is the
 * CSRF-equivalent for an unauthenticated external POST; these endpoints
 * deliberately do NOT run the same-origin guard.
 */

/** GET verification handshake — echo `hub.challenge` iff the verify token matches. */
export function handleWebhookVerification(
  searchParams: URLSearchParams,
  verifyToken: string | null | undefined = env.META_VERIFY_TOKEN,
): {
  status: number;
  body: string;
} {
  const challenge = handshakeChallenge(searchParams, verifyToken);
  return challenge ? { status: 200, body: challenge } : { status: 403, body: "Forbidden" };
}

/**
 * POST handler: verify the platform HMAC over the RAW body, then dispatch. A bad
 * or missing signature is REJECTED (401) — never processed. Malformed JSON → 400.
 * A valid event always returns 200 (even if a downstream reply fails) so Meta
 * doesn't retry a delivered event.
 */
export async function handleWebhookEvent(
  channel: ChatChannel,
  rawBody: string,
  signature: string | null | undefined,
  opts: { appSecret?: string; deps?: MessengerDeps } = {},
): Promise<{ status: number; outcomes?: HandleOutcome[] }> {
  if (!verifyMetaSignature(rawBody, signature, opts.appSecret ?? env.META_APP_SECRET)) {
    return { status: 401 };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400 };
  }
  const outcomes = await processWebhook(channel, payload, opts.deps);
  return { status: 200, outcomes };
}
