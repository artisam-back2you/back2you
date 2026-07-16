import type { Metadata } from "next";

import LogItemForm from "@/components/items/LogItemForm";

/**
 * `/inventory/new` (SPEC §8.2) — the "Log Found Item" form. Thin server
 * component; the client form creates the item and uploads photos through the
 * tenant-scoped, Staff-gated API (authorization + verification live server-side).
 */
export const metadata: Metadata = {
  title: "Log Found Item",
  description: "Record a newly found item.",
};

export default function NewItemPage() {
  return <LogItemForm />;
}
