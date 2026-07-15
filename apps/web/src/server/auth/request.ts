import "server-only";

import { z } from "zod";

import { env } from "@/lib/env";

/**
 * Shared request-boundary helpers for the auth routes/actions (AGENT.md §4/§5).
 */

/**
 * Login input schema. `.strict()` rejects unknown fields (defense against
 * parameter smuggling). Password is length-bounded (not trimmed — spaces can be
 * legitimate) and capped so a giant body can't be used to burn argon2 CPU.
 */
export const LoginSchema = z
  .object({
    username: z.string().trim().min(1, "Username is required").max(200),
    password: z.string().min(1, "Password is required").max(1024),
  })
  .strict();

export type LoginInput = z.infer<typeof LoginSchema>;

/**
 * Best-effort client IP for per-IP rate limiting. Trusts the first hop of
 * `x-forwarded-for` (Railway/most proxies set it), falling back to `x-real-ip`.
 * Never fatal — an unknown source collapses to a shared bucket, which is
 * strictly safer (more throttling), not less.
 */
export function getClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/** Origins accepted as same-origin for CSRF (the configured APP_URL). */
export function allowedOrigins(): string[] {
  return [env.APP_URL];
}
