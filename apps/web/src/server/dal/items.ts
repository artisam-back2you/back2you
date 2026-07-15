import "server-only";

import type { ItemStatus } from "@/generated/prisma/enums";
import type { Item } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";

import { requireCan, requireContext, type DalDeps } from "./context";
import { NotFoundError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Items DAL — the representative resource module (SPEC §5.2 Item, §10.2).
 *
 * This demonstrates the mandatory pattern every DAL resource module follows:
 *   1. `requireContext()`  — resolve session, fail closed if none.
 *   2. `requireCan()`      — central RBAC check for the action.
 *   3. `ctx.scoped().*`    — tenant-injected query (isolation by construction).
 *   4. `writeAudit()`      — record privileged mutations.
 *
 * UI / route handlers / server actions call these functions; they NEVER import
 * the Prisma client directly. The `deps` argument is a test seam only.
 */

export interface ListItemsInput {
  status?: ItemStatus;
  category?: string;
  /** Free-text filter over name (simple contains; hybrid search lands later). */
  q?: string;
  take?: number;
  cursor?: string;
}

export interface CreateItemInput {
  name: string;
  description?: string;
  category: string;
  locationId?: string;
  foundAt: Date;
  metadata?: Record<string, unknown>;
}

export interface UpdateItemInput {
  name?: string;
  description?: string;
  category?: string;
  status?: ItemStatus;
  locationId?: string | null;
}

/** List inventory for the caller's tenant. Staff+ only; always tenant-scoped. */
export async function listItems(
  input: ListItemsInput = {},
  deps?: DalDeps,
): Promise<Item[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:read");

  const take = Math.min(Math.max(input.take ?? 50, 1), 100);
  return ctx.scoped().item.findMany({
    where: {
      ...(input.status ? { status: input.status } : {}),
      ...(input.category ? { category: input.category } : {}),
      ...(input.q ? { name: { contains: input.q, mode: "insensitive" } } : {}),
    },
    orderBy: { foundAt: "desc" },
    take,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  }) as Promise<Item[]>;
}

/**
 * Fetch a single item by id, confined to the caller's tenant. A row in another
 * tenant is reported as `NotFoundError` (no cross-tenant existence oracle).
 */
export async function getItem(id: string, deps?: DalDeps): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:read");

  const item = await ctx.scoped().item.findFirst({ where: { id } });
  if (!item) throw new NotFoundError();
  return item as Item;
}

/** Log a new found item. Staff+ only. `tenantId`/`loggedById` come from session. */
export async function createItem(
  input: CreateItemInput,
  deps?: DalDeps,
): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:create");

  // Field-level type safety is preserved via `Omit<…, "tenantId">`; only the
  // tenantId omission is asserted, because `scoped()` injects it at runtime.
  const data: Omit<Prisma.ItemUncheckedCreateInput, "tenantId"> = {
    name: input.name,
    description: input.description ?? null,
    category: input.category,
    foundAt: input.foundAt,
    loggedById: ctx.user.userId,
    metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    ...(input.locationId ? { locationId: input.locationId } : {}),
  };

  const item = (await ctx.scoped().item.create({
    data: data as Prisma.ItemUncheckedCreateInput,
  })) as Item;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.create",
    entityType: "Item",
    entityId: item.id,
    diff: { name: item.name, category: item.category },
  });

  return item;
}

/**
 * Update an existing item within the caller's tenant. Uses a tenant-scoped
 * `updateMany` so a cross-tenant id affects zero rows → `NotFoundError`.
 */
export async function updateItem(
  id: string,
  input: UpdateItemInput,
  deps?: DalDeps,
): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:update");

  const result = await ctx.scoped().item.updateMany({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.locationId !== undefined
        ? { locationId: input.locationId }
        : {}),
    },
  });

  if (result.count === 0) throw new NotFoundError();

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.update",
    entityType: "Item",
    entityId: id,
    diff: input,
  });

  // Re-read through the scoped facade to return the fresh, tenant-safe row.
  return getItem(id, deps);
}
