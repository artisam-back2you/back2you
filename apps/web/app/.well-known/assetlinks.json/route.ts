import { buildAssetLinks } from "@/lib/assetlinks";
import { env } from "@/lib/env";

/**
 * Android Digital Asset Links (issue #52). Google's App Links verifier fetches
 * this to associate `https://{host}/t/{code}` / `/claim/{ref}` links with the
 * mobile app's package + signing certs, so tapping them opens the app.
 *
 * Public and unauthenticated by design (the verifier can't log in). Served on
 * every tenant host — App Links are per-domain, so each tenant custom domain
 * that wants app-open serves the same statement. Returns `[]` (valid, asserts
 * nothing) until ANDROID_APP_PACKAGE + ANDROID_CERT_FINGERPRINTS are set; the
 * fingerprints come from the release/debug keystore (native build sub-issue).
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  const statements = buildAssetLinks(
    env.ANDROID_APP_PACKAGE,
    env.ANDROID_CERT_FINGERPRINTS,
  );
  return new Response(JSON.stringify(statements), {
    headers: {
      "content-type": "application/json",
      // Env-driven and rarely changing — let CDNs/clients cache for an hour.
      "cache-control": "public, max-age=3600",
    },
  });
}
