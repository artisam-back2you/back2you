-- Push device-token registry (issue #51). One row per device delivery token
-- (FCM registration token / APNs token / web push id), owned by its user.
-- HAND-WRITTEN: `prisma migrate dev`'s diff also wants to DROP the hand-managed
-- HNSW vector indexes (it can't see them in the schema — Unsupported type), so
-- this migration is authored per docs/migrations.md instead of generated.

-- CreateEnum
CREATE TYPE "PushPlatform" AS ENUM ('ANDROID', 'IOS', 'WEB');

-- CreateTable
CREATE TABLE "PushToken" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "PushPlatform" NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushToken_pkey" PRIMARY KEY ("id")
);

-- The token is a global delivery credential: unique across tenants, so a
-- re-registered device re-homes rather than duplicates.
CREATE UNIQUE INDEX "PushToken_token_key" ON "PushToken"("token");

-- CreateIndex (dispatch looks up all of a user's devices)
CREATE INDEX "PushToken_tenantId_userId_idx" ON "PushToken"("tenantId", "userId");

-- AddForeignKey
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
