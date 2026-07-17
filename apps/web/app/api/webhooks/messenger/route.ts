import { NextResponse, type NextRequest } from "next/server";

import { handleWebhookEvent, handleWebhookVerification } from "@/server/services/meta-webhook";

/**
 * Meta Messenger webhook (SPEC §10.7, §11; issue #14).
 *   GET  → subscription verification handshake (echoes `hub.challenge`).
 *   POST → signature-verified (`X-Hub-Signature-256`) inbound events.
 *
 * EXTERNAL endpoint — no same-origin/CSRF guard (Meta's servers have no origin).
 * The HMAC signature IS the authentication. Always cheap + fast.
 */
export const dynamic = "force-dynamic";

export function GET(req: NextRequest): NextResponse {
  const { status, body } = handleWebhookVerification(req.nextUrl.searchParams);
  return new NextResponse(body, { status, headers: { "content-type": "text/plain" } });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const raw = await req.text();
  const { status } = await handleWebhookEvent(
    "MESSENGER",
    raw,
    req.headers.get("x-hub-signature-256"),
  );
  return NextResponse.json({ ok: status === 200 }, { status });
}
