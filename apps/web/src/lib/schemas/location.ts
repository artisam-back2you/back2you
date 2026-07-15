import { z } from "zod";

/**
 * Location input schemas (SPEC §5.2 Location, §10.6). Isomorphic (no
 * server-only imports) so the DAL, the route handlers, AND the client form can
 * share one source of truth (AGENT.md §4 "validate at every boundary").
 *
 * `name` is the only required field. Coordinates are optional but, when
 * supplied, must fall inside real WGS-84 bounds — a bad pin must never persist.
 */

/** WGS-84 latitude: −90..90 (finite, no NaN). */
export const latitudeSchema = z
  .number()
  .finite()
  .min(-90, "Latitude must be ≥ −90")
  .max(90, "Latitude must be ≤ 90");

/** WGS-84 longitude: −180..180 (finite, no NaN). */
export const longitudeSchema = z
  .number()
  .finite()
  .min(-180, "Longitude must be ≥ −180")
  .max(180, "Longitude must be ≤ 180");

/** Trim + collapse empty optionals to `undefined` (blank fields aren't values). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

export const createLocationSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    description: optionalText(2000),
    building: optionalText(120),
    room: optionalText(120),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
  })
  // Reject unknown fields on a sensitive mutation boundary (AGENT.md §4).
  .strict()
  // A single coordinate is meaningless — require both or neither.
  .refine(
    (v) =>
      (v.latitude === undefined) === (v.longitude === undefined),
    {
      message: "Latitude and longitude must be provided together.",
      path: ["latitude"],
    },
  );

/** Update: every field optional, but the same bounds + pairing rule apply. */
export const updateLocationSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120).optional(),
    description: optionalText(2000),
    building: optionalText(120),
    room: optionalText(120),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
  })
  .strict()
  .refine(
    (v) =>
      (v.latitude === undefined) === (v.longitude === undefined),
    {
      message: "Latitude and longitude must be provided together.",
      path: ["latitude"],
    },
  );

export type CreateLocationInput = z.infer<typeof createLocationSchema>;
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;
