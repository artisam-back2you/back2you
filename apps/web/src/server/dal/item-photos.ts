import "server-only";

import type { ItemPhoto } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";

import { attachPhotoSchema } from "@/lib/schemas/item";
import { verifyStoredImage } from "@/server/services/file-validation";
import { enqueueEmbedding } from "@/server/services/embedding-queue";
import { createPresignedDownload } from "@/server/services/storage";

import { matchLostReportsForItem } from "./lost-reports";

import {
  requireCan,
  requireContext,
  type DalDeps,
} from "./context";
import {
  NotFoundError,
  TenantScopeError,
  ValidationError,
} from "./errors";
import { writeAudit } from "./audit";

/**
 * Item-photos DAL (SPEC §5.2 ItemPhoto, §10.2). Attaching a photo is the second
 * half of the presigned-upload flow (#6): the client PUTs bytes to storage, then
 * calls the API which lands HERE. Before the row is created we:
 *   1. authorize `photo:upload` (Staff+) + confirm a concrete tenant,
 *   2. confirm the `storageKey` lives under THIS tenant's prefix (no cross-tenant
 *      or arbitrary object attach),
 *   3. confirm the parent item exists in-tenant,
 *   4. VERIFY the stored object's real type by magic bytes (AGENT.md §4) — a
 *      presigned PUT validates only the *declared* type; a client can still PUT
 *      arbitrary bytes, so we re-check before the object is ever usable,
 *   5. create the row inside a transaction that also maintains the single-primary
 *      invariant (`Item.primaryPhotoId` + `ItemPhoto.isPrimary`),
 *   6. ENQUEUE the embedding via the seam (no-op today, #9 fills it).
 *
 * Multi-write steps use `$transaction` (AGENT.md §11); `tenantId` is injected
 * explicitly into every operation inside the transaction (the tenant-scoped
 * facade cannot span a transaction).
 */

/** Test seam: override the post-upload verifier + embedding enqueue with spies. */
export interface PhotoDalDeps extends DalDeps {
  verifyImage?: typeof verifyStoredImage;
  enqueue?: typeof enqueueEmbedding;
}

/** A photo with a short-lived presigned GET url for rendering (never a raw key to clients). */
export interface ItemPhotoView {
  id: string;
  itemId: string;
  storageKey: string;
  contentType: string;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  isPrimary: boolean;
  embeddedAt: Date | null;
  createdAt: Date;
  /** Presigned GET url (300 s). Absent if signing is unavailable. */
  url: string | null;
}

/** List a tenant item's photos (with presigned urls). Staff+; tenant-scoped. */
export async function listItemPhotos(
  itemId: string,
  deps?: PhotoDalDeps,
): Promise<ItemPhotoView[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:read");

  const item = await ctx.scoped().item.findFirst({ where: { id: itemId } });
  if (!item) throw new NotFoundError();

  const photos = (await ctx.scoped().itemPhoto.findMany({
    where: { itemId },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  })) as ItemPhoto[];

  return Promise.all(photos.map((p) => toView(p)));
}

/**
 * Attach a photo to an item after its bytes were uploaded via presign (#6).
 * Staff+. See module docstring for the full verification pipeline.
 */
export async function attachItemPhoto(
  itemId: string,
  input: unknown,
  deps?: PhotoDalDeps,
): Promise<ItemPhotoView> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "photo:upload");
  const tenantId = ctx.tenantId;
  if (!tenantId) throw new TenantScopeError();

  const parsed = attachPhotoSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError("Invalid photo payload.");
  const photo = parsed.data;

  // The key MUST be one this tenant's presign minted — `tenants/{tenantId}/…`.
  if (!photo.storageKey.startsWith(`tenants/${tenantId}/`)) {
    throw new ValidationError("Storage key does not belong to this tenant.");
  }

  const item = await ctx.scoped().item.findFirst({ where: { id: itemId } });
  if (!item) throw new NotFoundError();

  // Magic-byte verification (AGENT.md §4) — reject a spoofed / non-image object.
  const verify = deps?.verifyImage ?? verifyStoredImage;
  const verified = await verify(photo.storageKey, photo.contentType);
  if (!verified.ok) {
    throw new ValidationError("Uploaded file is not a valid image.");
  }

  // First photo is primary by default; explicit `isPrimary` also promotes it.
  const makePrimary =
    photo.isPrimary === true || (item as { primaryPhotoId?: string | null }).primaryPhotoId == null;

  const created = (await ctx.prisma.$transaction(async (tx) => {
    const row = (await tx.itemPhoto.create({
      data: {
        tenantId,
        itemId,
        storageKey: photo.storageKey,
        contentType: photo.contentType,
        isPrimary: makePrimary,
        ...(photo.width !== undefined ? { width: photo.width } : {}),
        ...(photo.height !== undefined ? { height: photo.height } : {}),
        ...(photo.blurhash !== undefined ? { blurhash: photo.blurhash } : {}),
      } as Prisma.ItemPhotoUncheckedCreateInput,
    })) as ItemPhoto;

    if (makePrimary) {
      await tx.itemPhoto.updateMany({
        where: { itemId, tenantId, id: { not: row.id } },
        data: { isPrimary: false },
      });
      await tx.item.updateMany({
        where: { id: itemId, tenantId },
        data: { primaryPhotoId: row.id },
      });
    }
    return row;
  })) as ItemPhoto;

  // Embedding enqueue seam (#9). Best-effort: a failure must never abort attach
  // (AGENT.md §8 — the photo stays `embeddedAt = null` and is retried later).
  const enqueue = deps?.enqueue ?? enqueueEmbedding;
  try {
    await enqueue(created.id);
  } catch {
    /* swallow — embedding is retried by the matching epic; attach still succeeds */
  }

  // Report-lost match hook (#46): a newly-embedded found item may match an OPEN
  // lost report — notify that reporter. Best-effort; never blocks the attach.
  try {
    await matchLostReportsForItem({ itemId, tenantId }, { prisma: ctx.prisma });
  } catch {
    /* best-effort — a matching hiccup can't fail photo attach */
  }

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.photo.attach",
    entityType: "ItemPhoto",
    entityId: created.id,
    diff: { itemId, isPrimary: makePrimary },
  });

  return toView(created);
}

/**
 * Remove a photo from an item. Staff+; tenant-scoped. If the removed photo was
 * the primary, another remaining photo is promoted (or the pointer is cleared).
 */
export async function removeItemPhoto(
  itemId: string,
  photoId: string,
  deps?: PhotoDalDeps,
): Promise<{ id: string }> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "photo:upload");
  const tenantId = ctx.tenantId;
  if (!tenantId) throw new TenantScopeError();

  const photo = (await ctx
    .scoped()
    .itemPhoto.findFirst({ where: { id: photoId, itemId } })) as ItemPhoto | null;
  if (!photo) throw new NotFoundError();

  await ctx.prisma.$transaction(async (tx) => {
    await tx.itemPhoto.deleteMany({ where: { id: photoId, itemId, tenantId } });

    if (photo.isPrimary) {
      const next = (await tx.itemPhoto.findFirst({
        where: { itemId, tenantId },
        orderBy: { createdAt: "asc" },
      })) as ItemPhoto | null;

      await tx.item.updateMany({
        where: { id: itemId, tenantId },
        data: { primaryPhotoId: next ? next.id : null },
      });
      if (next) {
        await tx.itemPhoto.updateMany({
          where: { id: next.id, tenantId },
          data: { isPrimary: true },
        });
      }
    }
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.photo.remove",
    entityType: "ItemPhoto",
    entityId: photoId,
    diff: { itemId },
  });

  return { id: photoId };
}

/** Promote a photo to primary for its item. Staff+; tenant-scoped. */
export async function setPrimaryItemPhoto(
  itemId: string,
  photoId: string,
  deps?: PhotoDalDeps,
): Promise<{ id: string }> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "photo:upload");
  const tenantId = ctx.tenantId;
  if (!tenantId) throw new TenantScopeError();

  const photo = await ctx
    .scoped()
    .itemPhoto.findFirst({ where: { id: photoId, itemId } });
  if (!photo) throw new NotFoundError();

  await ctx.prisma.$transaction(async (tx) => {
    await tx.itemPhoto.updateMany({
      where: { itemId, tenantId, id: { not: photoId } },
      data: { isPrimary: false },
    });
    await tx.itemPhoto.updateMany({
      where: { id: photoId, tenantId },
      data: { isPrimary: true },
    });
    await tx.item.updateMany({
      where: { id: itemId, tenantId },
      data: { primaryPhotoId: photoId },
    });
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.photo.set_primary",
    entityType: "ItemPhoto",
    entityId: photoId,
    diff: { itemId },
  });

  return { id: photoId };
}

/** Project a photo row to a client-safe view with a best-effort presigned url. */
async function toView(p: ItemPhoto): Promise<ItemPhotoView> {
  let url: string | null = null;
  try {
    url = await createPresignedDownload(p.storageKey);
  } catch {
    url = null; // storage unavailable — the client falls back to a placeholder
  }
  return {
    id: p.id,
    itemId: p.itemId,
    storageKey: p.storageKey,
    contentType: p.contentType,
    width: p.width ?? null,
    height: p.height ?? null,
    blurhash: p.blurhash ?? null,
    isPrimary: p.isPrimary,
    embeddedAt: p.embeddedAt ?? null,
    createdAt: p.createdAt,
    url,
  };
}
