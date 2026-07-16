import { expect, test } from "@playwright/test";

import { createItem, DEMO, loginDemoAdmin, uniqueToken } from "./helpers";

/**
 * The happy-path lifecycle across the real stack (SPEC §17.10 integration/e2e):
 * staff logs a found item → a public user searches and gets a MASKED match →
 * initiates a claim → staff verify → approve → collect → the item is RETURNED.
 * Runs against Postgres — the text (FTS) path works without a Voyage key.
 */
test("staff-log → search → claim → verify → approve → collect → RETURNED", async ({
  request,
}) => {
  await loginDemoAdmin(request);

  // 1. Staff logs a found item with a run-unique, search-distinctive name.
  const token = uniqueToken("zephyr");
  const item = await createItem(request, {
    name: `${token} leather wallet`,
    category: "Wallet",
    description: `A ${token} brown leather wallet found in the atrium.`,
  });
  expect(item.status).toBe("AVAILABLE");

  // 2. Public text search returns a MASKED match (no name/photo/exact location).
  const searchRes = await request.post(`/api/search/text?t=${DEMO}`, {
    data: { q: token },
  });
  expect(searchRes.status()).toBe(200);
  const matches = (await searchRes.json()).data as Array<Record<string, unknown>>;
  const [match] = matches;
  if (!match) throw new Error(`text search returned no match for token ${token}`);
  // Masking invariant: only the safe projection is exposed.
  expect(Object.keys(match).sort()).toEqual(
    ["area", "category", "confidence", "foundAt", "ref", "similarity"].sort(),
  );
  const itemRef = match.ref as string;
  expect(itemRef).toMatch(/^M-/);

  // 3. A Default user initiates a claim from the masked ref (public, tenant-resolved).
  const claimRes = await request.post(`/api/claims?t=${DEMO}`, {
    data: {
      itemRef,
      claimantName: "Casey Claimant",
      claimantContact: "casey@example.com",
    },
  });
  expect(claimRes.status(), await claimRes.text()).toBe(201);
  const initiated = (await claimRes.json()).data as { referenceCode: string; claimId: string };
  expect(initiated.referenceCode).toMatch(/^CLM-/);
  const claimId = initiated.claimId;
  expect(claimId).toBeTruthy();

  // The item is reserved the moment a claim is initiated (no double-claim race).
  // GET /api/items/:id returns `{ item, photos }`.
  const reserved = await request.get(`/api/items/${item.id}`);
  expect((await reserved.json()).data.item.status).toBe("PENDING_CLAIM");

  // 4. The new claim surfaces in the staff queue, then walks the state machine.
  const claims = (await (await request.get(`/api/claims`)).json()).data as Array<{
    id: string;
    referenceCode: string;
  }>;
  expect(
    claims.some((c) => c.id === claimId && c.referenceCode === initiated.referenceCode),
    "the new claim should be in the staff queue",
  ).toBe(true);

  for (const action of ["verify", "approve", "collect"] as const) {
    const res = await request.patch(`/api/claims/${claimId}`, { data: { action } });
    expect(res.status(), `${action}: ${await res.text()}`).toBe(200);
  }

  // 5. Collection returns the item.
  const final = await request.get(`/api/items/${item.id}`);
  expect((await final.json()).data.item.status).toBe("RETURNED");
});
