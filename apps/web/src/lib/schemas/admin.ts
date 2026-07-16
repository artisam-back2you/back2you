import { z } from "zod";

/**
 * SuperAdmin console input schemas (SPEC §2, §8.3, §10.6; issue #17). Isomorphic
 * (no server-only imports) so the admin DAL, the `/api/admin/tenants` routes, and
 * the admin client forms share one contract (AGENT.md §4).
 *
 * These are the CROSS-TENANT provisioning surfaces — only reachable by a
 * SuperAdmin (enforced in the DAL). `plan` + `featureFlags` live in the tenant's
 * `settings` JSON; branding lives in its own columns (issue #15).
 */

/** Subscription tiers a SuperAdmin can assign. */
export const PLANS = ["free", "pro", "enterprise"] as const;
export type Plan = (typeof PLANS)[number];

/** The known per-tenant feature flags (gated capabilities, toggled by ops). */
export const FEATURE_FLAGS = ["trackers", "messenger", "mobile"] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

/** A URL-safe tenant slug: lowercase alnum with internal dashes. */
export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "Lowercase letters, digits and dashes only");

/** A bare hostname (no scheme/path), e.g. `lost.acme.com`. */
const hostSchema = z
  .string()
  .trim()
  .max(253)
  .regex(/^(?!-)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i, "Enter a hostname like lost.acme.com");

const featureFlagsSchema = z
  .object({
    trackers: z.boolean(),
    messenger: z.boolean(),
    mobile: z.boolean(),
  })
  .partial()
  .strict();

/** Provision a brand-new tenant. */
export const createTenantSchema = z
  .object({
    slug: slugSchema,
    displayName: z.string().trim().min(1, "Name is required").max(80),
    host: hostSchema.optional(),
    plan: z.enum(PLANS).default("free"),
  })
  .strict();

export type CreateTenantInput = z.infer<typeof createTenantSchema>;

/** Configure an existing tenant (partial). `host: null` clears the custom domain. */
export const updateTenantSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    host: hostSchema.nullable().optional(),
    plan: z.enum(PLANS).optional(),
    featureFlags: featureFlagsSchema.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

/** Enable / disable (soft-delete) a tenant. */
export const setTenantDisabledSchema = z.object({ disabled: z.boolean() }).strict();
export type SetTenantDisabledInput = z.infer<typeof setTenantDisabledSchema>;
