/**
 * Digital Asset Links statement builder (issue #52, Android App Links).
 *
 * The `/.well-known/assetlinks.json` route serves the statement list this
 * produces. Deliberately isomorphic + pure (no `env` import) so it is unit
 * testable; the route supplies the two env values.
 *
 * Contract: the statement is only asserted when BOTH the app package and at
 * least one signing-cert SHA-256 fingerprint are configured — otherwise an
 * empty list `[]` is returned, which is valid Digital Asset Links JSON that
 * asserts nothing (never a 404, never a half-configured statement).
 */

export interface AssetLinkStatement {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

/**
 * @param packageName  Android application id (e.g. `app.back2you.mobile`),
 *                     matching the Capacitor `CAP_APP_ID`.
 * @param fingerprints Comma-separated signing-cert SHA-256 fingerprints
 *                     (colon-delimited hex, as printed by `keytool`).
 */
export function buildAssetLinks(
  packageName: string | undefined,
  fingerprints: string | undefined,
): AssetLinkStatement[] {
  const prints = (fingerprints ?? "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter((f) => f.length > 0);
  if (!packageName || prints.length === 0) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: prints,
      },
    },
  ];
}
