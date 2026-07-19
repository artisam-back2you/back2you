-- Lost-item reports (SPEC §8.1, issue #46). Hand-written because the table
-- carries a pgvector `embedding vector(1024)` column + HNSW index, which Prisma
-- cannot manage (AGENT.md §11; same pattern as ItemPhoto, docs/migrations.md).
-- The `vector` extension is enabled by 20260715000001_enable_pgvector; the guard
-- below keeps this migration self-sufficient if ever replayed.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "LostReportStatus" AS ENUM ('OPEN', 'MATCHED', 'CLOSED');

-- CreateTable
CREATE TABLE "LostReport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reporterId" TEXT,
    "referenceCode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "contact" TEXT,
    "status" "LostReportStatus" NOT NULL DEFAULT 'OPEN',
    "notifyOptIn" BOOLEAN NOT NULL DEFAULT true,
    "embedding" vector(1024),
    "embeddingModel" TEXT,
    "embeddedAt" TIMESTAMP(3),
    "matchedItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LostReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LostReport_referenceCode_key" ON "LostReport"("referenceCode");
CREATE INDEX "LostReport_tenantId_status_idx" ON "LostReport"("tenantId", "status");
CREATE INDEX "LostReport_reporterId_idx" ON "LostReport"("reporterId");

-- AddForeignKey
ALTER TABLE "LostReport" ADD CONSTRAINT "LostReport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LostReport" ADD CONSTRAINT "LostReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- HNSW index for cosine KNN (SPEC §5.4) — the `<=>` operator pairs with
-- `vector_cosine_ops`. Matches a new found item's photo embeddings against OPEN
-- report embeddings (cross-modal, same 1024-dim Voyage space as #9).
CREATE INDEX "LostReport_embedding_hnsw_idx"
    ON "LostReport"
    USING hnsw ("embedding" vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);
