/**
 * Next.js instrumentation hook (runs once at server startup — Next 16).
 *
 * We import the typed env module here so that a missing or malformed REQUIRED
 * variable (e.g. `DATABASE_URL`) makes the server fail loudly AT BOOT with a
 * clear Zod error, rather than surfacing deep inside a request later. This does
 * NOT run during `next build` (only at `next dev` / `next start`), so builds
 * without runtime secrets still succeed. See `src/lib/env.ts`.
 */
export async function register() {
  // Only validate in the Node.js server runtime (skip edge, where server
  // secrets are neither present nor allowed).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("@/lib/env");
  }
}
