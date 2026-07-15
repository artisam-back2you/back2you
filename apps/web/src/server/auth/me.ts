import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";

/**
 * The self-profile projection returned by `GET /api/auth/me` and the login
 * response (SPEC §10.1: "current user + role + tenant"). Derived entirely from
 * the SERVER session identity — never from client input. `passwordHash` is never
 * selected, so it can never leak into a client payload (SPEC §5.2).
 */
export interface SessionProfile {
  userId: string;
  username: string;
  name: string;
  role: Role;
  tenantId: string | null;
  tenant: { id: string; slug: string; displayName: string } | null;
}

/**
 * Load the self-profile for an already-authenticated user id. This reads the
 * caller's OWN row (+ their tenant) — a self-scoped read, not cross-tenant — so
 * it legitimately uses the client directly rather than the tenant-scoped facade.
 * Selects only safe, client-exposable fields.
 */
export async function getSessionProfile(
  userId: string,
  prisma: Pick<PrismaClient, "user">,
): Promise<SessionProfile | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      name: true,
      role: true,
      tenantId: true,
      tenant: { select: { id: true, slug: true, displayName: true } },
    },
  });
  if (!user) return null;

  return {
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
    tenant: user.tenant
      ? {
          id: user.tenant.id,
          slug: user.tenant.slug,
          displayName: user.tenant.displayName,
        }
      : null,
  };
}
