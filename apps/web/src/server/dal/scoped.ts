import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";

import { TenantScopeError } from "./errors";

/**
 * Tenant isolation, enforced by construction (AGENT.md §3, SPEC §4).
 *
 * `scoped(prisma, ctx)` returns a restricted Prisma facade for the tenant-scoped
 * models. Every operation it exposes has the caller's `tenantId` injected into
 * the query — a missing `tenantId` filter is IMPOSSIBLE to express through this
 * facade, and a caller-supplied `tenantId` (in `where`/`data`) is always
 * overwritten with the session tenant. Regular DAL code must access the DB only
 * through this facade; the raw client is reserved for explicit SuperAdmin admin
 * functions (see `dal/admin.ts`).
 *
 * How the guarantee holds:
 *   - The tenant id is spread LAST (`{ ...where, tenantId }`), so it cannot be
 *     overridden by client input.
 *   - `findUnique`/`update`/`delete` rely on Prisma's extended-where-unique
 *     (GA since Prisma 5): the injected `tenantId` narrows the unique lookup, so
 *     a row in another tenant is simply "not found" (no cross-tenant reveal).
 *   - `scoped()` throws `TenantScopeError` when `ctx.tenantId` is null
 *     (SuperAdmin), forcing that traffic onto the explicit admin path.
 */

/** Minimal context shape the scoping helper needs. */
export interface ScopeContext {
  tenantId: string | null;
}

/** The models that carry a `tenantId` and may be accessed through `scoped()`. */
const TENANT_SCOPED_MODELS = [
  "user",
  "location",
  "item",
  "itemPhoto",
  "tracker",
  "trackerBatch",
  "claim",
  "searchLog",
  "notification",
  "messengerIdentity",
  "auditLog",
  "lostReport",
  "pushToken",
] as const;

type TenantScopedModel = (typeof TENANT_SCOPED_MODELS)[number];

/** The tenant-safe facade: the same delegate types, but every call is scoped. */
export type ScopedClient = Pick<PrismaClient, TenantScopedModel>;

/** Method names whose `data` argument must carry the tenant id. */
const DATA_METHODS = new Set(["create", "createMany", "createManyAndReturn"]);
/** Methods that take a `where` we must narrow by tenant. */
const WHERE_METHODS = new Set([
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);

type AnyArgs = Record<string, unknown>;

function withTenantWhere(args: AnyArgs, tenantId: string): AnyArgs {
  const where = (args.where as AnyArgs | undefined) ?? {};
  // Spread first, then force tenantId — client input can never override it.
  return { ...args, where: { ...where, tenantId } };
}

function withTenantData(
  method: string,
  args: AnyArgs,
  tenantId: string,
): AnyArgs {
  const data = args.data;
  if (Array.isArray(data)) {
    return { ...args, data: data.map((row) => ({ ...row, tenantId })) };
  }
  return {
    ...args,
    data: { ...((data as AnyArgs | undefined) ?? {}), tenantId },
  };
}

function scopeArgs(method: string, rawArgs: unknown, tenantId: string): AnyArgs {
  const args: AnyArgs =
    rawArgs && typeof rawArgs === "object" ? { ...(rawArgs as AnyArgs) } : {};

  if (method === "upsert") {
    // where narrows by tenant; the created row also gets the tenant id.
    const create = (args.create as AnyArgs | undefined) ?? {};
    return {
      ...withTenantWhere(args, tenantId),
      create: { ...create, tenantId },
    };
  }
  if (DATA_METHODS.has(method)) return withTenantData(method, args, tenantId);
  if (WHERE_METHODS.has(method)) return withTenantWhere(args, tenantId);

  // Unknown mutating surface: fail closed rather than risk an unscoped query.
  throw new TenantScopeError(
    `Operation "${method}" is not tenant-scopable through scoped(); use an explicit DAL function.`,
  );
}

/** Wrap a single Prisma model delegate so every call is tenant-scoped. */
function scopeDelegate<D extends object>(delegate: D, tenantId: string): D {
  return new Proxy(delegate, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      const method = String(prop);
      return (rawArgs?: unknown) => {
        const scopedArgs = scopeArgs(method, rawArgs, tenantId);
        return (value as (a: unknown) => unknown).call(target, scopedArgs);
      };
    },
  }) as D;
}

/**
 * Build the tenant-scoped Prisma facade for `ctx`. Throws `TenantScopeError`
 * when the context has no concrete tenant (SuperAdmin) — such callers MUST use
 * the explicit admin DAL, never the scoped path.
 */
export function scoped(prisma: PrismaClient, ctx: ScopeContext): ScopedClient {
  const tenantId = ctx.tenantId;
  if (tenantId == null) throw new TenantScopeError();

  const facade = {} as Record<TenantScopedModel, unknown>;
  for (const model of TENANT_SCOPED_MODELS) {
    facade[model] = scopeDelegate(
      prisma[model] as unknown as object,
      tenantId,
    );
  }
  return facade as ScopedClient;
}
