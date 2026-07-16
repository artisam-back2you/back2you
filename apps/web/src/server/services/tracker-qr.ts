import "server-only";

import QRCode from "qrcode";

/**
 * Tracker QR generation (SPEC §7, §10.5; issue #12). A printed sticker encodes
 * the tracker's public landing URL `https://{host}/t/{code}` — scanning it takes
 * the owner (or a finder) straight to registration / status. Server-side only
 * (`qrcode`), so a batch can be printed without any client dependency.
 */

/** The public landing URL a tracker's QR encodes. */
export function trackerUrl(host: string, code: string): string {
  // `host` is the bare request host (no scheme). Trackers are shared by URL, so
  // https is the only sane target for a printed code.
  return `https://${host}/t/${code}`;
}

/** Render a tracker code to a PNG QR buffer (512px, medium error-correction). */
export function trackerQrPng(host: string, code: string): Promise<Buffer> {
  return QRCode.toBuffer(trackerUrl(host, code), {
    type: "png",
    width: 512,
    margin: 2,
    errorCorrectionLevel: "M",
  });
}
