import { z } from "zod";

import { FONT_NAMES, type BrandColors } from "@/lib/theme";

/**
 * The tenant-editable branding projection (BRAND.md §8) — the shape read by the
 * settings page (via the DAL) and the root layout (via the cache). Lives here in
 * the isomorphic schema module so both the DAL and the cache can share it without
 * an import cycle.
 */
export interface TenantBranding {
  displayName: string;
  brandColors: BrandColors | null;
  logoUrl: string | null;
  fontFamily: string | null;
}

/**
 * Tenant branding input schema (SPEC §8.2 `/settings`, §17.7; BRAND.md §8).
 * Isomorphic (no server-only imports) so the DAL, the `PATCH /api/tenants/:id`
 * route, and the client settings form share ONE contract (AGENT.md §4).
 *
 * A tenant may edit ONLY: the three source colors, a logo URL, a display name,
 * and a font family (from the allowlist). Everything else in the design system
 * is fixed — there is no field here to change neutrals, spacing, or radius, so
 * the constraint is enforced by construction. The WCAG-AA CONTRAST check is a
 * separate semantic gate applied in the DAL (`checkContrast`), not expressible
 * in Zod.
 */

/** A `#rgb` or `#rrggbb` color. The theme engine re-validates on emit too. */
export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Must be a hex color like #003d9b");

/** Source colors. `primary` is required; `secondary`/`tertiary` are optional. */
export const brandColorsSchema = z
  .object({
    primary: hexColorSchema,
    secondary: hexColorSchema.optional(),
    tertiary: hexColorSchema.optional(),
  })
  .strict();

export type BrandColorsInput = z.infer<typeof brandColorsSchema>;

/**
 * The branding patch. Every field is optional (PATCH semantics — send only what
 * changes), but `.strict()` rejects unknown keys so a tenant can never smuggle
 * `settings`/`slug`/`host`/`disabledAt` through this surface.
 *
 * `logoUrl` is constrained to a same-origin path or an `https://` URL — a `data:`
 * or `javascript:` URL, or a plain string, is rejected (defense against a stored
 * URL that later renders in an <img>). Passing `null` clears the logo.
 */
export const updateBrandingSchema = z
  .object({
    displayName: z.string().trim().min(1, "Name is required").max(80).optional(),
    brandColors: brandColorsSchema.optional(),
    logoUrl: z
      .string()
      .trim()
      .max(2048)
      .refine(
        (v) => v.startsWith("/") || /^https:\/\//i.test(v),
        "Logo must be an https URL or a same-origin path",
      )
      .nullable()
      .optional(),
    fontFamily: z
      .enum(FONT_NAMES as [string, ...string[]])
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: "No branding fields to update",
  });

export type UpdateBrandingInput = z.infer<typeof updateBrandingSchema>;
