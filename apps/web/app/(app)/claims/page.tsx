import type { Metadata } from "next";

import ClaimCenter from "@/components/claims/ClaimCenter";

/**
 * `/claims` (SPEC §8.2) — staff Claim Center. Thin server component; the client
 * queue does all data access through the tenant-scoped, `claim:process`-gated
 * `/api/claims` endpoints.
 */
export const metadata: Metadata = {
  title: "Claims",
  description: "Verify, approve, and complete claims.",
};

export default function ClaimsPage() {
  return <ClaimCenter />;
}
