import { z } from "zod";

/**
 * Push device-token input schemas (issue #51). Isomorphic so the DAL, the
 * `/api/push/register` route, and the mobile bridge share ONE contract
 * (AGENT.md §4). The token is an opaque provider credential (FCM registration
 * token / APNs token / web push id) — validated only for shape/bounds, never
 * interpreted.
 */

export const PUSH_PLATFORMS = ["ANDROID", "IOS", "WEB"] as const;
export type PushPlatformInput = (typeof PUSH_PLATFORMS)[number];

/** FCM tokens run ~150–300 chars; 4096 is a generous provider-agnostic cap. */
const token = z.string().min(1, "Token is required").max(4096);

export const registerPushTokenSchema = z
  .object({
    platform: z.enum(PUSH_PLATFORMS),
    token,
  })
  .strict();

export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;

export const revokePushTokenSchema = z.object({ token }).strict();

export type RevokePushTokenInput = z.infer<typeof revokePushTokenSchema>;
