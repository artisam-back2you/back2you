import "server-only";

/**
 * S3-compatible object storage service (SPEC §14, AGENT.md §4 / §12).
 *
 * Photos, QR assets and query media live in object storage (MinIO in dev,
 * Railway store in prod). The app NEVER proxies image bytes through the request
 * path — clients upload straight to storage via a short-lived **presigned PUT**
 * and read via a **presigned GET** (AGENT.md §12 "serve via presigned URLs").
 *
 * This module is the ONLY place that constructs an S3 client or holds S3
 * credentials; it is `server-only` so keys can never reach the browser bundle.
 * Config comes exclusively from the validated `env` module (§15.1) — path-style
 * addressing (`S3_FORCE_PATH_STYLE`) is required for MinIO.
 */
import { randomUUID } from "node:crypto";

import {
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { env } from "@/lib/env";
import {
  extensionForType,
  type AllowedImageType,
} from "@/lib/uploads";

/** Presigned PUT lifetime — short by design (upload happens immediately). */
const PUT_URL_EXPIRY_SECONDS = 120;
/** Presigned GET lifetime — long enough to render, short enough to age out. */
const GET_URL_EXPIRY_SECONDS = 300;

/**
 * Lazily-constructed singleton S3 client. Lazy so importing this module (e.g. in
 * a unit test) does not force env validation or a client build until a storage
 * operation is actually performed.
 */
let client: S3Client | null = null;

function s3(): S3Client {
  if (client) return client;
  client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
  return client;
}

/** Test seam: inject a fake/localised client (e.g. a live MinIO in integration). */
export function __setStorageClient(fake: S3Client | null): void {
  client = fake;
}

export const bucket = env.S3_BUCKET;

/**
 * Readiness probe for object storage (issue #21): a cheap `HeadBucket` against
 * the configured bucket. Throws on any failure (unreachable / missing bucket /
 * bad credentials) so the health aggregator can mark storage NOT ready. Kept here
 * because this is the only module that holds the S3 client.
 */
export async function pingStorage(): Promise<void> {
  await s3().send(new HeadBucketCommand({ Bucket: bucket }));
}

/**
 * Mint a RANDOM, tenant-partitioned storage key. A user-supplied filename is
 * NEVER used as (or embedded in) the key — this prevents path traversal, key
 * collisions and information leakage (AGENT.md §4). Shape:
 *   `tenants/{tenantId}/items/{uuid}.{ext}`
 */
export function buildItemPhotoKey(
  tenantId: string,
  contentType: AllowedImageType,
): string {
  return `tenants/${tenantId}/items/${randomUUID()}.${extensionForType(contentType)}`;
}

export interface PresignedUpload {
  /** The presigned PUT URL the client uploads the bytes to. */
  url: string;
  /** The storage key the object will live at (server-generated, random). */
  key: string;
  /**
   * Headers the client MUST send with the PUT. `Content-Type` is signed, so the
   * upload is rejected by storage unless it matches the declared type — a client
   * cannot swap in a different content type after presign.
   */
  headers: Record<string, string>;
  /** Seconds until the URL expires (informational for the client). */
  expiresIn: number;
}

/**
 * Create a short-lived presigned PUT for a new object at `key`. The
 * `Content-Type` is bound into the signature so it can't be tampered with; the
 * REAL bytes are still verified server-side (magic bytes) after upload before
 * the object is considered usable — presign validation is necessary, not
 * sufficient.
 */
export async function createPresignedUpload(
  key: string,
  contentType: AllowedImageType,
): Promise<PresignedUpload> {
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
  });
  const url = await getSignedUrl(s3(), command, {
    expiresIn: PUT_URL_EXPIRY_SECONDS,
  });
  return {
    url,
    key,
    headers: { "Content-Type": contentType },
    expiresIn: PUT_URL_EXPIRY_SECONDS,
  };
}

/**
 * Create a short-lived presigned GET so a client can read an object directly
 * from storage (AGENT.md §12 — never stream image bytes through the app server).
 */
export async function createPresignedDownload(
  key: string,
  expiresIn: number = GET_URL_EXPIRY_SECONDS,
): Promise<string> {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(s3(), command, { expiresIn });
}

/**
 * Fetch the first `length` bytes of an object using a ranged GET. Used by the
 * magic-byte verifier to sniff the real file type from just the header — we
 * never pull the whole object into the app to validate it.
 */
export async function getObjectHeaderBytes(
  key: string,
  length: number,
): Promise<Uint8Array> {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    Range: `bytes=0-${length - 1}`,
  });
  const response = await s3().send(command);
  const body = response.Body;
  if (!body) return new Uint8Array(0);
  // `transformToByteArray` is provided by the AWS SDK's SdkStream mixin in Node.
  return (body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray();
}

/**
 * Fetch a WHOLE object's bytes. Used by the embedding pipeline (#9) to read a
 * stored photo before sending it to Voyage. `maxBytes` guards against pulling an
 * unexpectedly huge object into memory (uploads are already ≤10 MB by policy).
 */
export async function getObjectBytes(
  key: string,
  maxBytes = 12 * 1024 * 1024,
): Promise<Uint8Array> {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  const response = await s3().send(command);
  const body = response.Body;
  if (!body) return new Uint8Array(0);
  const bytes = await (
    body as { transformToByteArray(): Promise<Uint8Array> }
  ).transformToByteArray();
  if (bytes.byteLength > maxBytes) {
    throw new Error(
      `Stored object ${key} is ${bytes.byteLength} bytes, over the ${maxBytes} cap.`,
    );
  }
  return bytes;
}
