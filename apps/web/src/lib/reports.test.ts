import { describe, expect, it } from "vitest";

import {
  AGING_DAYS,
  computeClaimsReport,
  computeInventoryReport,
} from "./reports";

/** Report aggregation math (issue #16) — pure, no DB. */

const NOW = new Date("2026-07-16T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3600_000);

describe("computeInventoryReport", () => {
  const locNames = new Map([["loc1", "Front Desk"]]);
  const items = [
    { status: "AVAILABLE", category: "wallet", locationId: "loc1", foundAt: daysAgo(1), updatedAt: daysAgo(1) },
    { status: "AVAILABLE", category: "bag", locationId: null, foundAt: daysAgo(AGING_DAYS + 5), updatedAt: daysAgo(AGING_DAYS + 5) },
    { status: "PENDING_CLAIM", category: "wallet", locationId: "loc1", foundAt: daysAgo(1), updatedAt: daysAgo(1) },
    { status: "RETURNED", category: "keys", locationId: "loc1", foundAt: daysAgo(2), updatedAt: NOW }, // returned today
    { status: "ARCHIVED", category: "bag", locationId: null, foundAt: daysAgo(90), updatedAt: daysAgo(90) },
  ];

  const r = computeInventoryReport(items, locNames, NOW);

  it("counts by status and excludes ARCHIVED from the active total", () => {
    expect(r.byStatus).toEqual({ AVAILABLE: 2, PENDING_CLAIM: 1, RETURNED: 1, ARCHIVED: 1 });
    expect(r.total).toBe(4); // 5 − 1 archived
  });

  it("buckets by category and by location (name / 'No location'), sorted desc", () => {
    const cat = Object.fromEntries(r.byCategory.map((b) => [b.key, b.count]));
    expect(cat).toEqual({ wallet: 2, bag: 2, keys: 1 });
    expect(r.byCategory[0]!.count).toBe(2); // highest-count bucket first
    const loc = Object.fromEntries(r.byLocation.map((b) => [b.key, b.count]));
    expect(loc["Front Desk"]).toBe(3);
    expect(loc["No location"]).toBe(2);
  });

  it("counts aging (AVAILABLE/PENDING older than the window) and returned-today", () => {
    expect(r.aging).toBe(1); // only the AVAILABLE bag from 35 days ago
    expect(r.returnedToday).toBe(1);
  });
});

describe("computeClaimsReport", () => {
  it("computes collected/rejected, rejection rate, and avg time-to-return", () => {
    const claims = [
      { status: "COLLECTED", createdAt: daysAgo(3), collectedAt: daysAgo(1) }, // 48h
      { status: "COLLECTED", createdAt: daysAgo(2), collectedAt: daysAgo(1) }, // 24h
      { status: "REJECTED", createdAt: daysAgo(4), collectedAt: null },
      { status: "INITIATED", createdAt: daysAgo(1), collectedAt: null },
    ];
    const r = computeClaimsReport(claims);
    expect(r.total).toBe(4);
    expect(r.collected).toBe(2);
    expect(r.rejected).toBe(1);
    expect(r.rejectionRate).toBeCloseTo(1 / 3); // rejected / (collected+rejected)
    expect(r.avgTimeToReturnHours).toBe(36); // (48 + 24) / 2
  });

  it("handles no resolved claims (rate 0, avg null)", () => {
    const r = computeClaimsReport([{ status: "INITIATED", createdAt: NOW, collectedAt: null }]);
    expect(r.rejectionRate).toBe(0);
    expect(r.avgTimeToReturnHours).toBeNull();
  });
});
