import "server-only";

import { createSign } from "node:crypto";

import { env } from "@/lib/env";

/**
 * Real push sender — FCM HTTP v1 (issue #51), flag-gated exactly like the
 * SMTP/Voyage/Meta adapters: a NO-OP unless both `FCM_PROJECT_ID` and
 * `FCM_SERVICE_ACCOUNT_JSON` are set. Time-boxed (bounded fetch timeouts) and
 * best-effort — callers (the notification dispatcher) treat a throw as
 * "leave unsent, retry later"; nothing here may hang a request path (same
 * rationale as the #33 SMTP fix).
 *
 * FCM v1 auth: OAuth2 access token minted from the service account via a
 * self-signed RS256 JWT (google-auth without the SDK — one POST). The access
 * token is cached until shortly before expiry.
 *
 * APNs: iOS devices are reached through FCM too (the Firebase app registers
 * the APNs token with FCM), so one sender covers both platforms; a direct
 * APNs adapter can slot in behind the same `PushSender` seam later.
 */

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 5000;

export interface PushMessage {
  token: string;
  platform: string;
  /** FCM v1 `data` messages require STRING values only. Must be PII-free. */
  data: Record<string, string>;
}

/** Whether the real FCM sender is configured (both env vars present). */
export function isPushConfigured(): boolean {
  return Boolean(env.FCM_PROJECT_ID && env.FCM_SERVICE_ACCOUNT_JSON);
}

/**
 * Flatten a notification row into the FCM `data` contract: routing fields +
 * the (already PII-free, AGENT.md §7) payload, values stringified because FCM
 * v1 rejects non-string data values.
 */
export function pushDataContract(row: {
  id: string;
  type: string;
  payload: Record<string, unknown>;
}): Record<string, string> {
  const data: Record<string, string> = {
    type: row.type,
    notificationId: row.id,
  };
  for (const [k, v] of Object.entries(row.payload)) {
    if (v == null) continue;
    data[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return data;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

/** Base64url without padding (JWT segments). */
function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

/** Mint (or reuse) an OAuth2 access token for the FCM scope. */
async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: FCM_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key).toString("base64url");
  const assertion = `${header}.${claims}.${signature}`;

  const res = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`FCM oauth token exchange failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = {
    token: body.access_token,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
  return body.access_token;
}

/**
 * Send ONE data message to ONE device via FCM HTTP v1. Throws on any failure
 * (misconfig, timeout, non-2xx) — the dispatcher catches and leaves the
 * notification row unsent. Never logs the device token.
 */
export async function sendFcmPush(msg: PushMessage): Promise<void> {
  if (!isPushConfigured()) return; // flag off → no-op by contract
  const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON!) as ServiceAccount;
  const accessToken = await getAccessToken(sa);

  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${env.FCM_PROJECT_ID}/messages:send`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: { token: msg.token, data: msg.data } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!res.ok) throw new Error(`FCM send failed (${res.status})`);
}
