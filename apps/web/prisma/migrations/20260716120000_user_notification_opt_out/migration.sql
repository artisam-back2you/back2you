-- Add per-user outbound-notification opt-out (issue #13, SPEC §7).
-- In-app notifications are still recorded; only email/push/chat are suppressed.
ALTER TABLE "User" ADD COLUMN "notificationOptOut" BOOLEAN NOT NULL DEFAULT false;
