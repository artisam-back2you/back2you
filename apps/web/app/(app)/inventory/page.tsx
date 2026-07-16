import type { Metadata } from "next";

import InventoryTable from "@/components/items/InventoryTable";

/**
 * `/inventory` (SPEC §8.2) — Staff inventory table + filters + CSV export. A thin
 * server component; the interactive table does all data access through the
 * tenant-scoped, Staff-gated `/api/items` endpoints.
 */
export const metadata: Metadata = {
  title: "Inventory",
  description: "Browse, filter, and export found items.",
};

export default function InventoryPage() {
  return <InventoryTable />;
}
