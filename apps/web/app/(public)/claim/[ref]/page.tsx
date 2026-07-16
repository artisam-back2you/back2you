import type { Metadata } from "next";

import ClaimConfirmation from "@/components/claims/ClaimConfirmation";
import ClaimInitiation from "@/components/claims/ClaimInitiation";

/**
 * `/claim/[ref]` (SPEC §8.1; issue #11). A single public route that serves both
 * ends of the claim flow, distinguished by the reference PREFIX so #10's
 * "Start a claim" link (which carries an ITEM masked ref, `M-…`) lands here:
 *   - `M-…`  → claim INITIATION form (name + contact → POST /api/claims).
 *   - `CLM-…`→ claim CONFIRMATION + collection instructions.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Claim",
  description: "Claim a found item and get collection instructions.",
};

export default async function ClaimPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { ref } = await params;
  const { t } = await searchParams;
  const isClaimReference = ref.toUpperCase().startsWith("CLM-");

  return (
    <main className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="mx-auto flex max-w-2xl flex-col gap-gutter px-container-mobile py-gutter md:px-container-desktop md:py-10">
        {isClaimReference ? (
          <ClaimConfirmation reference={ref} tenantSlug={t} />
        ) : (
          <ClaimInitiation itemRef={ref} tenantSlug={t} />
        )}
      </div>
    </main>
  );
}
