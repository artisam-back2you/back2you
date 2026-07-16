/**
 * Report shapes (SPEC §12; issue #16). ISOMORPHIC — shared by the reports DAL
 * (which computes them) and the `/reports` UI (which renders them).
 */

/** Items still unclaimed and older than this many days count as "aging". */
export const AGING_DAYS = 30;

export interface CountBucket {
  key: string;
  count: number;
}

export interface InventoryReport {
  /** Active inventory (excludes ARCHIVED). */
  total: number;
  byStatus: Record<string, number>;
  byCategory: CountBucket[];
  byLocation: CountBucket[];
  /** AVAILABLE/PENDING_CLAIM items found more than `AGING_DAYS` ago. */
  aging: number;
  returnedToday: number;
}

export interface ClaimsReport {
  total: number;
  byStatus: Record<string, number>;
  collected: number;
  rejected: number;
  /** rejected / (collected + rejected), 0..1; 0 when nothing resolved. */
  rejectionRate: number;
  /** Mean hours from initiation to collection (COLLECTED claims); null if none. */
  avgTimeToReturnHours: number | null;
}

/** Pure aggregation of item rows into the inventory report. */
export function computeInventoryReport(
  items: Array<{
    status: string;
    category: string;
    locationId: string | null;
    foundAt: Date;
    updatedAt: Date;
  }>,
  locationNames: Map<string, string>,
  now: Date,
): InventoryReport {
  const byStatus: Record<string, number> = {};
  const categoryCounts = new Map<string, number>();
  const locationCounts = new Map<string, number>();
  const agingCutoff = new Date(now.getTime() - AGING_DAYS * 24 * 3600_000);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  let total = 0;
  let aging = 0;
  let returnedToday = 0;

  for (const it of items) {
    byStatus[it.status] = (byStatus[it.status] ?? 0) + 1;
    if (it.status !== "ARCHIVED") total += 1;

    categoryCounts.set(it.category, (categoryCounts.get(it.category) ?? 0) + 1);

    const locKey = it.locationId
      ? (locationNames.get(it.locationId) ?? "Unknown location")
      : "No location";
    locationCounts.set(locKey, (locationCounts.get(locKey) ?? 0) + 1);

    if (
      (it.status === "AVAILABLE" || it.status === "PENDING_CLAIM") &&
      it.foundAt < agingCutoff
    ) {
      aging += 1;
    }
    if (it.status === "RETURNED" && it.updatedAt >= startOfToday) {
      returnedToday += 1;
    }
  }

  return {
    total,
    byStatus,
    byCategory: toSortedBuckets(categoryCounts),
    byLocation: toSortedBuckets(locationCounts),
    aging,
    returnedToday,
  };
}

/** Pure aggregation of claim rows into the claims report. */
export function computeClaimsReport(
  claims: Array<{ status: string; createdAt: Date; collectedAt: Date | null }>,
): ClaimsReport {
  const byStatus: Record<string, number> = {};
  let collected = 0;
  let rejected = 0;
  let sumReturnMs = 0;
  let collectedWithTime = 0;

  for (const c of claims) {
    byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
    if (c.status === "COLLECTED") {
      collected += 1;
      if (c.collectedAt) {
        sumReturnMs += c.collectedAt.getTime() - c.createdAt.getTime();
        collectedWithTime += 1;
      }
    }
    if (c.status === "REJECTED") rejected += 1;
  }

  const resolved = collected + rejected;
  return {
    total: claims.length,
    byStatus,
    collected,
    rejected,
    rejectionRate: resolved === 0 ? 0 : rejected / resolved,
    avgTimeToReturnHours:
      collectedWithTime === 0
        ? null
        : Math.round((sumReturnMs / collectedWithTime / 3600_000) * 10) / 10,
  };
}

function toSortedBuckets(counts: Map<string, number>): CountBucket[] {
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
