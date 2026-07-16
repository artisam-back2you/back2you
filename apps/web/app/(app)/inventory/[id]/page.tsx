import type { Metadata } from "next";

import ItemDetail from "@/components/items/ItemDetail";
import { getCurrentUser } from "@/server/auth/context";

/**
 * `/inventory/[id]` (SPEC §8.2) — item detail / edit. Thin server component: it
 * awaits the async route params (Next 16) and resolves the caller's role so the
 * client can show the Admin-only archive control. All data access + authorization
 * happen through the tenant-scoped DAL behind `/api/items/:id`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Item detail",
  description: "View and edit a found item.",
};

export default async function ItemDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  const canArchive =
    user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  return <ItemDetail itemId={id} canArchive={canArchive} />;
}
