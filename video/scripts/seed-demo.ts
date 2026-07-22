import { request } from "@playwright/test";
import { createItem, listItemNames, loadEnv, loginAsAdmin } from "./lib/http";

loadEnv();

interface SeedItem {
  name: string;
  category: string;
  description: string;
  daysAgo: number;
}

const ITEMS: SeedItem[] = [
  {
    name: "Blue North Face backpack",
    category: "backpack",
    description: "Blue North Face backpack left on the 2nd floor near the elevators.",
    daysAgo: 2,
  },
  {
    name: "Black North Face backpack",
    category: "backpack",
    description: "Black North Face backpack found in the cafeteria.",
    daysAgo: 5,
  },
  {
    name: "Brown leather wallet",
    category: "wallet",
    description: "Brown leather wallet with a few cards inside.",
    daysAgo: 1,
  },
  {
    name: "Apple iPhone 15",
    category: "electronics",
    description: "Apple iPhone 15, black, found in a meeting room.",
    daysAgo: 3,
  },
  {
    name: "Ray-Ban sunglasses",
    category: "clothing",
    description: "Ray-Ban sunglasses found on a park bench.",
    daysAgo: 7,
  },
  {
    name: "House keys on a lanyard",
    category: "keys",
    description: "House keys on a blue lanyard.",
    daysAgo: 4,
  },
];

function isoDaysAgo(days: number): string {
  // Deterministic-ish: use a fixed recent offset from a base date to keep
  // foundAt non-future and stable across runs. Base = 2026-07-22.
  const base = new Date("2026-07-22T12:00:00Z").getTime();
  return new Date(base - days * 86_400_000).toISOString();
}

async function main(): Promise<void> {
  const ctx = await request.newContext({
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    extraHTTPHeaders: { Origin: process.env.E2E_BASE_URL ?? "http://localhost:3000" },
  });
  try {
    await loginAsAdmin(ctx);
    const existing = await listItemNames(ctx);
    let created = 0;
    for (const item of ITEMS) {
      if (existing.has(item.name)) {
        console.info(`[seed] skip existing "${item.name}"`);
        continue;
      }
      await createItem(ctx, {
        name: item.name,
        category: item.category,
        description: item.description,
        foundAt: isoDaysAgo(item.daysAgo),
      });
      created += 1;
      console.info(`[seed] created "${item.name}"`);
    }
    console.info(`[seed] done; created ${created}, total target ${ITEMS.length}.`);
  } finally {
    await ctx.dispose();
  }
}

main().catch((err) => {
  console.error("[seed] failed:", err);
  process.exitCode = 1;
});
