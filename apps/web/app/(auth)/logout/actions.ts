"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  clearSessionCookie,
  destroySession,
  isRequestSameOrigin,
  readSessionToken,
} from "@/server/auth";
import { allowedOrigins } from "@/server/auth/request";
import { prisma } from "@/server/db";

/**
 * Logout server action (SPEC §8.4, §9). Destroys the server-side session ROW
 * (real invalidation, not just cookie removal), clears the cookie, and returns
 * to /login. Origin-verified (AGENT.md §5). Idempotent — safe with no session.
 */
export async function logoutAction(): Promise<void> {
  const h = await headers();
  const sameOrigin = isRequestSameOrigin({
    origin: h.get("origin"),
    host: h.get("host"),
    secFetchSite: h.get("sec-fetch-site"),
    allowedOrigins: allowedOrigins(),
  });
  // On a bad origin, do nothing destructive — just bounce to login.
  if (sameOrigin) {
    const token = await readSessionToken();
    if (token) await destroySession(token, { prisma });
    await clearSessionCookie();
  }
  redirect("/login");
}
