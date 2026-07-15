"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  isRequestSameOrigin,
  performLogin,
  setSessionCookie,
} from "@/server/auth";
import { allowedOrigins, getClientIp, LoginSchema } from "@/server/auth/request";
import { prisma } from "@/server/db";
import { resolveTenantFromRequest } from "@/lib/tenant";

/**
 * Login server action (SPEC §8.4). Shares the exact same `performLogin` flow as
 * `POST /api/auth/login`, so the form and the API can never diverge in their
 * security behaviour (rate-limit, argon2 verify, generic error, session issue).
 *
 * Server Actions already carry Next's built-in same-origin protection; we ALSO
 * verify the origin explicitly (AGENT.md §5) before performing the mutation.
 */

export interface LoginActionState {
  error?: string;
}

/** Only allow same-site, absolute-path redirects (no open-redirect). */
function safeNext(next: FormDataEntryValue | null): string {
  const value = typeof next === "string" ? next : "";
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  return "/dashboard";
}

export async function loginAction(
  _prev: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const h = await headers();

  // Explicit CSRF/origin check (defense-in-depth over Next's built-in guard).
  const sameOrigin = isRequestSameOrigin({
    origin: h.get("origin"),
    host: h.get("host"),
    secFetchSite: h.get("sec-fetch-site"),
    allowedOrigins: allowedOrigins(),
  });
  if (!sameOrigin) {
    return { error: "Your session could not be verified. Please try again." };
  }

  const parsed = LoginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: "Please enter both a username and password." };
  }

  const tenantSlug = formData.get("t");
  const tenant = await resolveTenantFromRequest(
    typeof tenantSlug === "string" && tenantSlug ? tenantSlug : null,
  );

  const outcome = await performLogin(
    {
      username: parsed.data.username,
      password: parsed.data.password,
      tenantId: tenant?.id ?? null,
      ip: getClientIp(h),
      userAgent: h.get("user-agent"),
    },
    prisma,
  );

  if (!outcome.ok) {
    if (outcome.kind === "rate_limited") {
      return {
        error:
          outcome.reason === "lockout"
            ? "Too many failed attempts. Please wait a few minutes before trying again."
            : "Too many attempts from your network. Please wait a few minutes and try again.",
      };
    }
    return { error: "Invalid username or password." };
  }

  await setSessionCookie(outcome.session.token, outcome.session.expiresAt);
  // redirect() throws NEXT_REDIRECT — must be outside any catch. Success path.
  redirect(safeNext(formData.get("next")));
}
