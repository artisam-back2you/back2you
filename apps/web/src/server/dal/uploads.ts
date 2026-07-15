import "server-only";

/**
 * Uploads DAL — authorization spine for presigned photo uploads (SPEC §10.2,
 * AGENT.md §3 / §4).
 *
 * The presign action is a privileged, tenant-scoped operation, so it goes
 * through the DAL like every other data touch:
 *   1. `requireContext()` — resolve the session, fail closed if none.
 *   2. `requireCan('photo:upload')` — central RBAC check (Staff+).
 *   3. mint a RANDOM key partitioned by the session's tenant — the tenantId
 *      comes from the server session, NEVER from the client.
 *
 * The route handler calls this; it never talks to the storage service or the
 * RBAC policy directly. `tenantId` is guaranteed concrete here: `photo:upload`
 * is denied to the tenant-less SuperAdmin by the RBAC boundary check, and we
 * assert it defensively before building a key.
 */
import { TenantScopeError } from "./errors";
import { requireCan, requireContext, type DalDeps } from "./context";
import {
  buildItemPhotoKey,
  createPresignedUpload,
  type PresignedUpload,
} from "@/server/services/storage";
import type { AllowedImageType } from "@/lib/uploads";

export interface PresignUploadInput {
  contentType: AllowedImageType;
  /** Declared byte size — already Zod-validated (≤ 10 MB) at the route boundary. */
  size: number;
}

/**
 * Authorize and mint a presigned PUT for an item photo. Staff+ only; the storage
 * key is random and scoped to the caller's own tenant.
 */
export async function presignItemPhotoUpload(
  input: PresignUploadInput,
  deps?: DalDeps,
): Promise<PresignedUpload> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "photo:upload");

  // Defense in depth: `photo:upload` is never granted to a null-tenant caller,
  // but never build an unscoped key even if the policy changed.
  if (!ctx.tenantId) throw new TenantScopeError();

  const key = buildItemPhotoKey(ctx.tenantId, input.contentType);
  return createPresignedUpload(key, input.contentType);
}
