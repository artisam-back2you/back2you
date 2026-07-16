import "server-only";

import type { ItemStatus } from "@/generated/prisma/enums";
import type { Item } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";

import {
  canTransition,
  isItemStatus,
  type ItemStatusValue,
} from "@/lib/item-status";
import {
  createItemSchema,
  updateItemSchema,
  type CreateItemInput,
  type UpdateItemInput,
} from "@/lib/schemas/item";

import { requireCan, requireContext, type DalContext, type DalDeps } from "./context";
import { ConflictError, NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Items DAL (SPEC §5.2 Item, §10.2). The mandatory DAL pattern (AGENT.md §3):
 *   1. `requireContext()`  — resolve session, fail closed if none.
 *   2. `requireCan()`      — central RBAC check for the action.
 *   3. `ctx.scoped().*`    — tenant-injected query (isolation by construction).
 *   4. `writeAudit()`      — record privileged mutations.
 *
 * UI / route handlers / server actions call these functions; they NEVER import
 * the Prisma client directly. The `deps` argument is a test seam only.
 */

/** Filters shared by list/count (SPEC §10.2: category, status, date, location, q). */
export interface ItemFilter {
  status?: ItemStatus;
  category?: string;
  /** Free-text filter over name (case-insensitive contains; hybrid search lands with #9). */
  q?: string;
  locationId?: string;
  foundFrom?: Date;
  foundTo?: Date;
}

export interface ListItemsInput extends ItemFilter {
  take?: number;
  skip?: number;
  cursor?: string;
}

/** Build the tenant-scoped `where` for a filter. `tenantId` is injected by `scoped()`. */
function buildWhere(filter: ItemFilter): Prisma.ItemWhereInput {
  const foundAt =
    filter.foundFrom || filter.foundTo
      ? {
          ...(filter.foundFrom ? { gte: filter.foundFrom } : {}),
          ...(filter.foundTo ? { lte: filter.foundTo } : {}),
        }
      : undefined;

  return {
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.category ? { category: filter.category } : {}),
    ...(filter.locationId ? { locationId: filter.locationId } : {}),
    ...(filter.q ? { name: { contains: filter.q, mode: "insensitive" } } : {}),
    ...(foundAt ? { foundAt } : {}),
  };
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
    where: buildWhere(input),
    // Total ordering: `foundAt` alone is non-unique, so an `id` tiebreaker is
    // required for the `id`-cursor export loop to be stable — otherwise rows
    // tied on `foundAt` can be skipped/duplicated across a batch boundary.
    orderBy: [{ foundAt: "desc" }, { id: "desc" }],
    take,
    ...(input.skip ? { skip: input.skip } : {}),
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  }) as Promise<Item[]>;
}

/** Count inventory matching a filter, for the caller's tenant (pagination totals). */
export async function countItems(
  filter: ItemFilter = {},
  deps?: DalDeps,
): Promise<number> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:read");
  return ctx.scoped().item.count({ where: buildWhere(filter) });
}

export interface ItemPage {
  items: Item[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Offset-paginated inventory list + total, tenant-scoped. Backs `GET /api/items`.
 */
export async function listItemsPage(
  input: ItemFilter & { page?: number; pageSize?: number } = {},
  deps?: DalDeps,
): Promise<ItemPage> {
  const page = Math.max(input.page ?? 1, 1);
  const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), 100);
  const [items, total] = await Promise.all([
    listItems({ ...input, take: pageSize, skip: (page - 1) * pageSize }, deps),
    countItems(input, deps),
  ]);
  return { items, total, page, pageSize };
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
  input: CreateItemInput | Record<string, unknown>,
  deps?: DalDeps,
): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:create");

  const parsed = parse(createItemSchema, input);

  // Fold free-text `notes` into the metadata bag (Item has no notes column).
  const metadata: Record<string, unknown> = { ...(parsed.metadata ?? {}) };
  if (parsed.notes !== undefined) metadata.notes = parsed.notes;

  const data: Omit<Prisma.ItemUncheckedCreateInput, "tenantId"> = {
    name: parsed.name,
    description: parsed.description ?? null,
    category: parsed.category,
    foundAt: parsed.foundAt,
    loggedById: ctx.user.userId,
    metadata: metadata as Prisma.InputJsonValue,
    ...(parsed.locationId ? { locationId: parsed.locationId } : {}),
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
 * Update an existing item within the caller's tenant. A status change is gated by
 * the SPEC §5.1 state machine (illegal transitions → `ConflictError`). The
 * current status is read (tenant-scoped) BEFORE the write so the machine sees the
 * true `from`; a cross-tenant id is `NotFoundError` at that read.
 */
export async function updateItem(
  id: string,
  input: UpdateItemInput | Record<string, unknown>,
  deps?: DalDeps,
): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:update");

  const parsed = parse(updateItemSchema, input);

  const current = await ctx.scoped().item.findFirst({ where: { id } });
  if (!current) throw new NotFoundError();

  if (parsed.status !== undefined) {
    assertTransition((current as Item).status as ItemStatusValue, parsed.status);
  }

  const metadataPatch = buildNotesPatch(current as Item, parsed.notes);

  const result = await ctx.scoped().item.updateMany({
    where: { id },
    data: {
      ...(parsed.name !== undefined ? { name: parsed.name } : {}),
      ...(parsed.description !== undefined
        ? { description: parsed.description ?? null }
        : {}),
      ...(parsed.category !== undefined ? { category: parsed.category } : {}),
      ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      ...(parsed.locationId !== undefined
        ? { locationId: parsed.locationId }
        : {}),
      ...(metadataPatch ? { metadata: metadataPatch } : {}),
    },
  });

  if (result.count === 0) throw new NotFoundError();

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.update",
    entityType: "Item",
    entityId: id,
    diff: {
      fields: Object.keys(parsed),
      ...(parsed.status !== undefined
        ? { status: { from: (current as Item).status, to: parsed.status } }
        : {}),
    },
  });

  return getItem(id, deps);
}

/**
 * Soft-delete / archive an item. ADMIN-ONLY via `can('item:delete')` (SPEC §2,
 * §10.2). Archiving is modelled as a status transition to `ARCHIVED` (never a
 * hard delete — inventory history is retained), so it too respects the machine.
 */
export async function archiveItem(
  id: string,
  deps?: DalDeps,
): Promise<Item> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:delete");

  const current = await ctx.scoped().item.findFirst({ where: { id } });
  if (!current) throw new NotFoundError();

  assertTransition((current as Item).status as ItemStatusValue, "ARCHIVED");

  await ctx.scoped().item.updateMany({
    where: { id },
    data: { status: "ARCHIVED" as ItemStatus },
  });

  await writeAudit(ctx.prisma, ctx.user, {
    action: "item.archive",
    entityType: "Item",
    entityId: id,
    diff: { status: { from: (current as Item).status, to: "ARCHIVED" } },
  });

  return getItem(id, deps);
}

export interface InventoryStats {
  total: number;
  available: number;
  pendingClaims: number;
  returnedToday: number;
}

/**
 * Dashboard counters (SPEC §8.2 `/dashboard`): total (non-archived), available,
 * pending claims, returned today. Tenant-scoped; Staff+.
 */
export async function getInventoryStats(
  deps?: DalDeps,
): Promise<InventoryStats> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "item:read");

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const scoped = ctx.scoped();
  const [available, pendingClaims, returnedToday, archived, all] =
    await Promise.all([
      scoped.item.count({ where: { status: "AVAILABLE" as ItemStatus } }),
      scoped.item.count({ where: { status: "PENDING_CLAIM" as ItemStatus } }),
      scoped.item.count({
        where: {
          status: "RETURNED" as ItemStatus,
          updatedAt: { gte: startOfToday },
        },
      }),
      scoped.item.count({ where: { status: "ARCHIVED" as ItemStatus } }),
      scoped.item.count({}),
    ]);

  return {
    total: all - archived, // "active" inventory excludes archived
    available,
    pendingClaims,
    returnedToday,
  };
}

// ── internal helpers ────────────────────────────────────────────────────────

/** Parse through a schema, mapping a Zod failure to the DAL's `ValidationError`. */
function parse<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  input: unknown,
): T {
  const result = schema.safeParse(input);
  if (!result.success || result.data === undefined) throw new ValidationError();
  return result.data;
}

/** Assert a status transition is legal, else `ConflictError` (409). */
function assertTransition(from: ItemStatusValue, to: ItemStatusValue): void {
  if (!isItemStatus(from)) throw new ValidationError("Unknown current status.");
  if (!canTransition(from, to)) {
    throw new ConflictError(`Cannot change status from ${from} to ${to}.`);
  }
}

/**
 * Merge a new `notes` value into the item's existing metadata bag, returning the
 * full replacement object (Prisma Json columns are replaced wholesale, not
 * deep-merged). Returns `undefined` when notes weren't part of the patch.
 */
function buildNotesPatch(
  current: Item,
  notes: string | undefined,
): Prisma.InputJsonValue | undefined {
  if (notes === undefined) return undefined;
  const existing =
    current.metadata && typeof current.metadata === "object"
      ? (current.metadata as Record<string, unknown>)
      : {};
  return { ...existing, notes } as Prisma.InputJsonValue;
}

// Re-export the context type for sibling DAL modules that build on it.
export type { DalContext };
