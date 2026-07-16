import { describe, expect, it } from "vitest";

import {
  attachPhotoSchema,
  createItemSchema,
  listItemsQuerySchema,
  updateItemSchema,
} from "./item";

/**
 * Item input schemas (SPEC §5.2, §10.2, issue #8). These are the shared
 * source-of-truth validators for the DAL, routes, and client forms — so their
 * contract is pinned here directly.
 */

describe("createItemSchema", () => {
  const valid = {
    name: "Blue backpack",
    category: "bag",
    foundAt: "2026-07-15T10:00:00.000Z",
  };

  it("accepts a minimal valid item and coerces foundAt to a Date", () => {
    const r = createItemSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.foundAt).toBeInstanceOf(Date);
  });

  it("requires a non-empty name and category", () => {
    expect(createItemSchema.safeParse({ ...valid, name: "" }).success).toBe(
      false,
    );
    expect(createItemSchema.safeParse({ ...valid, category: "  " }).success).toBe(
      false,
    );
  });

  it("rejects a future foundAt (beyond the small skew tolerance)", () => {
    const future = new Date(Date.now() + 24 * 3600_000).toISOString();
    expect(
      createItemSchema.safeParse({ ...valid, foundAt: future }).success,
    ).toBe(false);
  });

  it("is .strict() — unknown fields are rejected", () => {
    expect(
      createItemSchema.safeParse({ ...valid, tenantId: "evil", status: "AVAILABLE" })
        .success,
    ).toBe(false);
  });

  it("trims blank optional text down to undefined", () => {
    const r = createItemSchema.safeParse({ ...valid, description: "   ", notes: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.description).toBeUndefined();
      expect(r.data.notes).toBeUndefined();
    }
  });
});

describe("updateItemSchema", () => {
  it("accepts a status-only patch", () => {
    const r = updateItemSchema.safeParse({ status: "RETURNED" });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown status value", () => {
    expect(updateItemSchema.safeParse({ status: "LOST" }).success).toBe(false);
  });

  it("allows null to clear the location, but rejects an empty string", () => {
    expect(updateItemSchema.safeParse({ locationId: null }).success).toBe(true);
    expect(updateItemSchema.safeParse({ locationId: "" }).success).toBe(false);
  });
});

describe("listItemsQuerySchema", () => {
  it("applies pagination defaults", () => {
    const r = listItemsQuerySchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.page).toBe(1);
      expect(r.data.pageSize).toBe(20);
    }
  });

  it("coerces string query params to numbers/dates", () => {
    const r = listItemsQuerySchema.safeParse({ page: "3", pageSize: "50" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.page).toBe(3);
      expect(r.data.pageSize).toBe(50);
    }
  });

  it("caps pageSize at 100", () => {
    expect(listItemsQuerySchema.safeParse({ pageSize: "500" }).success).toBe(
      false,
    );
  });
});

describe("attachPhotoSchema", () => {
  const valid = { storageKey: "tenants/A/items/uuid.jpg", contentType: "image/jpeg" };

  it("accepts a valid attach body and defaults isPrimary to false", () => {
    const r = attachPhotoSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.isPrimary).toBe(false);
  });

  it("rejects a disallowed content type", () => {
    expect(
      attachPhotoSchema.safeParse({ ...valid, contentType: "image/gif" }).success,
    ).toBe(false);
  });

  it("is .strict() — no filename or extra fields", () => {
    expect(
      attachPhotoSchema.safeParse({ ...valid, filename: "hack.jpg" }).success,
    ).toBe(false);
  });
});
