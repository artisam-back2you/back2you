import { z } from "zod";

/**
 * Tenant user-management input schemas (SPEC §2, §8.2, §10.6; issue #45).
 * Isomorphic (no server-only imports) so the DAL, the `/api/users` routes, and
 * the client form share ONE contract (AGENT.md §4).
 *
 * These are the OWN-TENANT user-administration surfaces — reachable only by an
 * Admin (enforced in the DAL via `user:manage`). A tenant Admin may only assign
 * the tenant-scoped roles; `SUPER_ADMIN` is deliberately excluded from the enum
 * so it can never be granted through this surface.
 */

/** The roles a tenant Admin may assign. SUPER_ADMIN is intentionally absent. */
export const ASSIGNABLE_ROLES = ["ADMIN", "STAFF", "DEFAULT"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

const username = z
  .string()
  .trim()
  .min(3, "Username must be at least 3 characters")
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i, "Letters, digits, dot, dash, underscore only");

const name = z.string().trim().min(1, "Name is required").max(80);
const email = z.string().trim().email("Enter a valid email").max(160);

/** Create a user in the caller's tenant. A temporary password is set by the Admin. */
export const createUserSchema = z
  .object({
    username,
    name,
    email: email.optional(),
    role: z.enum(ASSIGNABLE_ROLES),
    tempPassword: z
      .string()
      .min(12, "Temporary password must be at least 12 characters")
      .max(200),
  })
  .strict();

export type CreateUserInput = z.infer<typeof createUserSchema>;

/**
 * Update a user in the caller's tenant (partial). `isActive: false` deactivates.
 * `username`/`passwordHash` are intentionally NOT editable here — a rename or a
 * password reset is a separate, deliberate action.
 */
export const updateUserSchema = z
  .object({
    name: name.optional(),
    email: email.nullable().optional(),
    role: z.enum(ASSIGNABLE_ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** The non-sensitive user projection returned to the client — never a hash. */
export interface UserView {
  id: string;
  username: string;
  name: string;
  email: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}
