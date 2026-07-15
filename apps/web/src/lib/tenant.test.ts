import { describe, expect, it, vi } from "vitest";

import {
  resolveTenant,
  type ResolvedTenant,
  type TenantReader,
} from "./tenant";

/**
 * Server-side tenant resolution (SPEC §8). Proves host / subdomain / ?t= slug
 * precedence and that disabled tenants never resolve — all via a fake reader.
 */

const demo: ResolvedTenant = {
  id: "t-demo",
  slug: "demo",
  displayName: "Demo",
  host: "lostfound.demo.edu",
};

function readerFor(tenants: ResolvedTenant[]): {
  prisma: TenantReader;
  calls: Array<Record<string, unknown>>;
} {
  const calls: Array<Record<string, unknown>> = [];
  const findFirst = vi.fn(async (args: { where: Record<string, unknown> }) => {
    calls.push(args.where);
    const w = args.where;
    // Model disabledAt:null as "must be enabled"; our fixtures are all enabled.
    return (
      tenants.find(
        (t) =>
          (w.host !== undefined && t.host === w.host) ||
          (w.slug !== undefined && t.slug === w.slug),
      ) ?? null
    );
  });
  return { prisma: { tenant: { findFirst } }, calls };
}

describe("resolveTenant()", () => {
  it("matches a custom domain by exact host", async () => {
    const { prisma } = readerFor([demo]);
    const t = await resolveTenant(
      { host: "lostfound.demo.edu:3000" },
      { prisma },
    );
    expect(t?.slug).toBe("demo");
  });

  it("matches a subdomain label under a configured root domain", async () => {
    const { prisma } = readerFor([demo]);
    const t = await resolveTenant(
      { host: "demo.back2you.app" },
      { prisma, rootDomains: ["back2you.app"] },
    );
    expect(t?.slug).toBe("demo");
  });

  it("falls back to an explicit ?t= slug override", async () => {
    const { prisma } = readerFor([demo]);
    const t = await resolveTenant(
      { host: "unknown.example.com", slug: "demo" },
      { prisma, rootDomains: [] },
    );
    expect(t?.slug).toBe("demo");
  });

  it("returns null when nothing matches", async () => {
    const { prisma } = readerFor([demo]);
    const t = await resolveTenant({ host: "nope.example.com" }, { prisma });
    expect(t).toBeNull();
  });

  it("always constrains lookups with disabledAt: null", async () => {
    const { prisma, calls } = readerFor([demo]);
    await resolveTenant({ host: "lostfound.demo.edu" }, { prisma });
    expect(calls[0]).toMatchObject({ disabledAt: null });
  });

  it("ignores the 'www' label as a tenant subdomain", async () => {
    const { prisma, calls } = readerFor([demo]);
    await resolveTenant(
      { host: "www.back2you.app" },
      { prisma, rootDomains: ["back2you.app"] },
    );
    // Only the host lookup ran; no slug lookup for "www".
    expect(calls.every((w) => w.slug !== "www")).toBe(true);
  });
});
