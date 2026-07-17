/**
 * Reusable SSRF guard for any future fetch of an externally-influenced URL
 * (issue #19; AGENT.md §4). Today the app fetches only FIXED hosts (Voyage, the
 * S3 endpoint, map providers) and `images.remotePatterns` is empty, so there is
 * no attacker-supplied-URL fetch — this is the preventative control (+ its test)
 * that any such future path (admin-supplied media, webhook media) must route
 * through. `#14`'s Meta media allowlist is a specialised instance of this shape.
 *
 * The guard is defense-in-depth: even an allowlisted host is refused if it
 * resolves to a private / loopback / link-local literal (blocks the classic
 * cloud-metadata `169.254.169.254` and internal-network SSRF pivots).
 */

export class BlockedUrlError extends Error {
  constructor(reason: string) {
    super(`URL blocked (SSRF guard): ${reason}`);
    this.name = "BlockedUrlError";
  }
}

const PRIVATE_IPV4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./, // link-local incl. cloud metadata
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
];

/** True for hostnames that are loopback / private / link-local literals. */
export function isPrivateHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, ""); // strip IPv6 brackets
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "0.0.0.0" || h === "::" || h === "::1") return true;
  // IPv6 loopback/ULA (fc00::/7)/link-local (fe80::/10) — coarse prefix check.
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) {
    return true;
  }
  return PRIVATE_IPV4.some((re) => re.test(h));
}

/**
 * Assert a URL is https, on an allowlisted host (exact or subdomain), and not a
 * private/loopback target. Returns the parsed URL or throws {@link BlockedUrlError}.
 * `allowedHosts` are bare hostnames (e.g. `graph.facebook.com`).
 */
export function assertAllowedHttpUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new BlockedUrlError("unparseable URL");
  }
  if (url.protocol !== "https:") throw new BlockedUrlError(`non-https scheme: ${url.protocol}`);
  if (isPrivateHostname(url.hostname)) throw new BlockedUrlError(`private/loopback host: ${url.hostname}`);
  const host = url.hostname.toLowerCase();
  const allowed = allowedHosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));
  if (!allowed) throw new BlockedUrlError(`host not on allowlist: ${url.hostname}`);
  return url;
}
