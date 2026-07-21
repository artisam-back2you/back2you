import { vi } from "vitest";

/**
 * In-memory Prisma test double (unit-level; no database).
 *
 * Each model store honours a simple scalar-equality `where` filter — enough to
 * prove tenant isolation: since `scoped()` injects `tenantId` into every query,
 * a store row belonging to another tenant simply never matches. All methods are
 * `vi.fn` spies so tests can also assert the exact (scoped) args they received.
 */

export type Row = Record<string, unknown> & { id: string };
type Args = Record<string, unknown>;

function matches(where: unknown, row: Row): boolean {
  if (where == null || typeof where !== "object") return true;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (value !== null && typeof value === "object") {
      // Support the common `{ in: [...] }` operator (e.g. status ∈ set); other
      // object matchers (e.g. { contains }) stay non-matching for determinism.
      const op = value as Record<string, unknown>;
      if (Array.isArray(op.in)) {
        if (!op.in.includes(row[key])) return false;
        continue;
      }
      return false;
    }
    if (row[key] !== value) return false;
  }
  return true;
}

export interface ModelStore {
  rows: Row[];
  findMany: ReturnType<typeof vi.fn>;
  findFirst: ReturnType<typeof vi.fn>;
  findUnique: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
  createMany: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  updateMany: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  deleteMany: ReturnType<typeof vi.fn>;
  count: ReturnType<typeof vi.fn>;
  upsert: ReturnType<typeof vi.fn>;
  aggregate: ReturnType<typeof vi.fn>;
  groupBy: ReturnType<typeof vi.fn>;
}

export function makeModelStore(initial: Row[] = []): ModelStore {
  const store = { rows: [...initial] } as ModelStore;
  let seq = initial.length;

  store.findMany = vi.fn(
    async (args: Args = {}) =>
      store.rows.filter((r) => matches(args.where, r)),
  );
  store.findFirst = vi.fn(
    async (args: Args = {}) =>
      store.rows.find((r) => matches(args.where, r)) ?? null,
  );
  store.findUnique = vi.fn(
    async (args: Args = {}) =>
      store.rows.find((r) => matches(args.where, r)) ?? null,
  );
  store.create = vi.fn(async (args: Args) => {
    const data = (args.data as Row) ?? ({} as Row);
    // Mirror Prisma's `@default(now())` for `createdAt` so a create-then-return
    // row has the timestamp the real client would set; explicit data still wins.
    const row: Row = { createdAt: new Date(), ...data, id: (data.id as string) ?? `id_${++seq}` };
    store.rows.push(row);
    return row;
  });
  store.createMany = vi.fn(async (args: Args) => {
    const data = (args.data as Row[]) ?? [];
    for (const d of data)
      store.rows.push({ createdAt: new Date(), ...d, id: (d.id as string) ?? `id_${++seq}` });
    return { count: data.length };
  });
  store.update = vi.fn(async (args: Args) => {
    const idx = store.rows.findIndex((r) => matches(args.where, r));
    if (idx < 0) throw new Error("Record to update not found.");
    store.rows[idx] = { ...store.rows[idx], ...(args.data as Row) } as Row;
    return store.rows[idx];
  });
  store.updateMany = vi.fn(async (args: Args) => {
    let count = 0;
    store.rows = store.rows.map((r) => {
      if (matches(args.where, r)) {
        count += 1;
        return { ...r, ...(args.data as Row) } as Row;
      }
      return r;
    });
    return { count };
  });
  store.delete = vi.fn(async (args: Args) => {
    const idx = store.rows.findIndex((r) => matches(args.where, r));
    if (idx < 0) throw new Error("Record to delete not found.");
    const [removed] = store.rows.splice(idx, 1);
    return removed;
  });
  store.deleteMany = vi.fn(async (args: Args) => {
    const before = store.rows.length;
    store.rows = store.rows.filter((r) => !matches(args.where, r));
    return { count: before - store.rows.length };
  });
  store.count = vi.fn(
    async (args: Args = {}) =>
      store.rows.filter((r) => matches(args.where, r)).length,
  );
  store.upsert = vi.fn(async (args: Args) => {
    // Flatten a compound-unique where (`{ a_b: { a, b } }`) into leaf scalars.
    const flat: Record<string, unknown> = {};
    for (const [k, v] of Object.entries((args.where ?? {}) as Record<string, unknown>)) {
      if (v && typeof v === "object") Object.assign(flat, v);
      else flat[k] = v;
    }
    const existing = store.rows.find((r) =>
      Object.entries(flat).every(([k, val]) => r[k] === val),
    );
    if (existing) {
      Object.assign(existing, (args.update as Row) ?? {});
      return existing;
    }
    const data = { ...(args.create as Row), ...flat } as Row;
    const row: Row = { ...data, id: (data.id as string) ?? `id_${++seq}` };
    store.rows.push(row);
    return row;
  });
  store.aggregate = vi.fn();
  store.groupBy = vi.fn();

  return store;
}

export interface FakePrisma {
  item: ModelStore;
  itemPhoto: ModelStore;
  location: ModelStore;
  tracker: ModelStore;
  trackerBatch: ModelStore;
  claim: ModelStore;
  searchLog: ModelStore;
  notification: ModelStore;
  messengerIdentity: ModelStore;
  user: ModelStore;
  auditLog: ModelStore;
  session: ModelStore;
  tenant: ModelStore;
  lostReport: ModelStore;
  pushToken: ModelStore;
  /**
   * Minimal `$transaction` double. Interactive form runs the callback with the
   * same in-memory client (no real atomicity — sufficient for unit tests that
   * exercise the multi-write ordering); array form resolves the promises.
   */
  $transaction: ReturnType<typeof vi.fn>;
}

export function makeFakePrisma(
  seed: { items?: Row[]; locations?: Row[]; itemPhotos?: Row[] } = {},
): FakePrisma {
  const client: FakePrisma = {
    item: makeModelStore(seed.items ?? []),
    itemPhoto: makeModelStore(seed.itemPhotos ?? []),
    location: makeModelStore(seed.locations ?? []),
    tracker: makeModelStore(),
    trackerBatch: makeModelStore(),
    claim: makeModelStore(),
    searchLog: makeModelStore(),
    notification: makeModelStore(),
    messengerIdentity: makeModelStore(),
    user: makeModelStore(),
    auditLog: makeModelStore(),
    session: makeModelStore(),
    tenant: makeModelStore(),
    lostReport: makeModelStore(),
    pushToken: makeModelStore(),
    $transaction: vi.fn(),
  };

  client.$transaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: FakePrisma) => unknown)(client);
    }
    if (Array.isArray(arg)) return Promise.all(arg);
    return undefined;
  });

  return client;
}
