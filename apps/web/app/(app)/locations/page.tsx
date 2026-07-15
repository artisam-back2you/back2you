import type { Metadata } from "next";

import LocationsManager from "@/components/locations/LocationsManager";

/**
 * `/locations` — Staff location management + map (SPEC §8.2).
 *
 * A thin server component: it renders the client `LocationsManager`, which does
 * all data access through the tenant-scoped, Staff-gated `/api/locations`
 * endpoints (authorization + tenant isolation live server-side in the DAL). The
 * map itself is loaded client-only (maplibre-gl is not SSR-safe).
 */
export const metadata: Metadata = {
  title: "Locations",
  description: "Manage locations and map pins.",
};

export default function LocationsPage() {
  return <LocationsManager />;
}
