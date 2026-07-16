import { type APIRequestContext, expect } from "@playwright/test";

/**
 * Shared e2e helpers. The seeded credentials come from the same env the seed
 * script reads (`SEED_ADMIN_*`), so CI and local dev stay in lockstep with
 * `prisma/seed.ts`. The demo tenant Admin (`admin`@`demo`) is a STAFF+ actor.
 */
export const DEMO = "demo";

const USERNAME = process.env.SEED_ADMIN_USERNAME ?? "admin";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "";

async function detail(res: { status(): number; text(): Promise<string> }) {
  return `HTTP ${res.status()} — ${await res.text()}`;
}

/** Log in as the demo tenant Admin (ADMIN). Cookies persist on the context. */
export async function loginDemoAdmin(request: APIRequestContext): Promise<void> {
  expect(PASSWORD, "SEED_ADMIN_PASSWORD must be set to run the e2e suite").not.toBe("");
  const res = await request.post(`/api/auth/login?t=${DEMO}`, {
    data: { username: USERNAME, password: PASSWORD },
  });
  expect(await detail(res)).toContain("HTTP 200");
}

/** A distinctive, FTS-friendly token unique per run (so text search finds ONE item). */
export function uniqueToken(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Create an AVAILABLE found item (staff). Returns the created item row. */
export async function createItem(
  request: APIRequestContext,
  fields: { name: string; category: string; description?: string },
): Promise<{ id: string; status: string; name: string }> {
  const res = await request.post(`/api/items`, {
    data: { foundAt: new Date().toISOString(), ...fields },
  });
  expect(await detail(res), "create item").toContain("HTTP 201");
  return (await res.json()).data;
}

export const seedCreds = { USERNAME, PASSWORD };
