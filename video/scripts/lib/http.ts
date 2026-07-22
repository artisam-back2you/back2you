import dotenv from "dotenv";
import path from "node:path";
import { expect, type APIRequestContext } from "@playwright/test";

loadEnv();

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const TENANT = "demo";

const USERNAME = process.env.SEED_ADMIN_USERNAME ?? "admin";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "";

/** Load the repo-root .env (three levels up from video/scripts/lib). */
export function loadEnv(): void {
  dotenv.config({
    path: path.resolve(import.meta.dirname, "..", "..", "..", ".env"),
  });
}

/** Log in as the demo tenant Admin. Cookies persist on `request`. Mirrors tests/e2e/helpers.ts. */
export async function loginAsAdmin(request: APIRequestContext): Promise<void> {
  expect(PASSWORD, "SEED_ADMIN_PASSWORD must be set in repo-root .env").not.toBe("");
  const res = await request.post(`/api/auth/login?t=${TENANT}`, {
    data: { username: USERNAME, password: PASSWORD },
    headers: { Origin: BASE },
  });
  expect(await detail(res), "admin login").toContain("HTTP 200");
}

/** Create an AVAILABLE found item (staff). Mirrors tests/e2e/helpers.ts. */
export async function createItem(
  request: APIRequestContext,
  fields: { name: string; category: string; description?: string; foundAt: string },
): Promise<{ id: string; name: string }> {
  const res = await request.post(`/api/items`, {
    data: { ...fields },
    headers: { Origin: BASE },
  });
  expect(await detail(res), `create item "${fields.name}"`).toContain("HTTP 201");
  const json = await res.json();
  return { id: json.data.id, name: json.data.name };
}

/** List all inventory item names (paginated) for idempotency checks. */
export async function listItemNames(request: APIRequestContext): Promise<Set<string>> {
  const names = new Set<string>();
  let page = 1;
  for (;;) {
    const res = await request.get(`/api/items?page=${page}&pageSize=100`, {
      headers: { Origin: BASE },
    });
    expect(await detail(res), "list items").toContain("HTTP 200");
    const json = await res.json();
    for (const it of json.data ?? []) names.add(it.name as string);
    const meta = json.meta ?? {};
    if (page >= (meta.pageCount ?? 1)) break;
    page += 1;
  }
  return names;
}

async function detail(res: { status(): number; text(): Promise<string> }): Promise<string> {
  return `HTTP ${res.status()} — ${await res.text()}`;
}
