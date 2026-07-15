import "server-only";

import type { Location } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import {
  createLocationSchema,
  updateLocationSchema,
} from "@/lib/schemas/location";

import { requireCan, requireContext, type DalDeps } from "./context";
import { NotFoundError, ValidationError } from "./errors";
import { writeAudit } from "./audit";

/**
 * Locations DAL (SPEC §5.2 Location, §8.2 `/locations`, §10.6).
 *
 * Follows the mandatory DAL pattern (AGENT.md §3):
 *   1. `requireContext()`         — resolve session, fail closed if none.
 *   2. `requireCan(…,'location:manage')` — central RBAC (Staff+).
 *   3. `ctx.scoped().location.*`  — tenant-injected query (isolation by construction).
 *   4. `writeAudit()`             — record privileged mutations.
 *
 * Input is Zod-validated at this boundary too (defense in depth) even though the
 * route handlers validate first — a caller reaching the DAL directly must never
 * be able to persist an out-of-range coordinate or an empty name.
 */

/**
 * Parse `input` through `schema`, converting a Zod failure into the DAL's
 * `ValidationError` (safe, stable code) rather than leaking Zod internals.
 */
function parseOrThrow<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  input: unknown,
): T {
  const result = schema.safeParse(input);
  if (!result.success || result.data === undefined) {
    throw new ValidationError();
  }
  return result.data;
}

/** List every location for the caller's tenant. Staff+; always tenant-scoped. */
export async function listLocations(deps?: DalDeps): Promise<Location[]> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "location:manage");

  return ctx.scoped().location.findMany({
    orderBy: { name: "asc" },
  }) as Promise<Location[]>;
}

/**
 * Fetch one location by id, confined to the caller's tenant. A row in another
 * tenant is reported as `NotFoundError` (no cross-tenant existence oracle).
 */
export async function getLocation(
  id: string,
  deps?: DalDeps,
): Promise<Location> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "location:manage");

  const location = await ctx.scoped().location.findFirst({ where: { id } });
  if (!location) throw new NotFoundError();
  return location as Location;
}

/** Create a location. Staff+. `tenantId` is injected from the session, never input. */
export async function createLocation(
  input: unknown,
  deps?: DalDeps,
): Promise<Location> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "location:manage");

  const parsed = parseOrThrow(createLocationSchema, input);

  const data: Omit<Prisma.LocationUncheckedCreateInput, "tenantId"> = {
    name: parsed.name,
    description: parsed.description ?? null,
    building: parsed.building ?? null,
    room: parsed.room ?? null,
    latitude: parsed.latitude ?? null,
    longitude: parsed.longitude ?? null,
  };

  const location = (await ctx.scoped().location.create({
    data: data as Prisma.LocationUncheckedCreateInput,
  })) as Location;

  await writeAudit(ctx.prisma, ctx.user, {
    action: "location.create",
    entityType: "Location",
    entityId: location.id,
    diff: {
      name: location.name,
      hasCoords: location.latitude != null && location.longitude != null,
    },
  });

  return location;
}

/**
 * Update a location within the caller's tenant. Uses a tenant-scoped
 * `updateMany` so a cross-tenant id affects zero rows → `NotFoundError`.
 */
export async function updateLocation(
  id: string,
  input: unknown,
  deps?: DalDeps,
): Promise<Location> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "location:manage");

  const parsed = parseOrThrow(updateLocationSchema, input);

  const data: Prisma.LocationUpdateInput = {
    ...(parsed.name !== undefined ? { name: parsed.name } : {}),
    ...(parsed.description !== undefined
      ? { description: parsed.description ?? null }
      : {}),
    ...(parsed.building !== undefined
      ? { building: parsed.building ?? null }
      : {}),
    ...(parsed.room !== undefined ? { room: parsed.room ?? null } : {}),
    ...(parsed.latitude !== undefined
      ? { latitude: parsed.latitude ?? null }
      : {}),
    ...(parsed.longitude !== undefined
      ? { longitude: parsed.longitude ?? null }
      : {}),
  };

  const result = await ctx.scoped().location.updateMany({
    where: { id },
    data,
  });
  if (result.count === 0) throw new NotFoundError();

  await writeAudit(ctx.prisma, ctx.user, {
    action: "location.update",
    entityType: "Location",
    entityId: id,
    diff: { fields: Object.keys(data) },
  });

  // Re-read through the scoped facade to return the fresh, tenant-safe row.
  return getLocation(id, deps);
}

/**
 * Delete a location within the caller's tenant. Tenant-scoped `deleteMany` so a
 * cross-tenant id affects zero rows → `NotFoundError` (no cross-tenant delete).
 */
export async function deleteLocation(
  id: string,
  deps?: DalDeps,
): Promise<{ id: string }> {
  const ctx = await requireContext(deps);
  requireCan(ctx, "location:manage");

  const result = await ctx.scoped().location.deleteMany({ where: { id } });
  if (result.count === 0) throw new NotFoundError();

  await writeAudit(ctx.prisma, ctx.user, {
    action: "location.delete",
    entityType: "Location",
    entityId: id,
  });

  return { id };
}
