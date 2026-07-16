import { describe, expect, it } from "vitest";

import {
  NOTIFICATION_TYPES,
  describeNotification,
  emailContent,
  isExternalChannel,
} from "./notifications";

/** Notification copy + channel classification (issue #13). PII-safety matters. */

describe("describeNotification", () => {
  it("renders a staff new-claim notice with a Claim Center link", () => {
    const d = describeNotification(NOTIFICATION_TYPES.NEW_CLAIM, {
      referenceCode: "CLM-1234-5678",
      itemCategory: "wallet",
    });
    expect(d.body).toContain("wallet");
    expect(d.body).toContain("CLM-1234-5678");
    expect(d.href).toBe("/claims");
  });

  it("renders claimant status copy per status", () => {
    const approved = describeNotification(NOTIFICATION_TYPES.CLAIM_STATUS, {
      referenceCode: "CLM-1", itemCategory: "bag", status: "APPROVED",
    });
    expect(approved.body).toMatch(/approved/i);
    expect(approved.href).toBeNull();
  });

  it("only ever reads safe fields — an injected name/photo can't appear", () => {
    const d = describeNotification(NOTIFICATION_TYPES.CLAIM_STATUS, {
      referenceCode: "CLM-1", itemCategory: "bag", status: "VERIFIED",
      name: "Jane Doe", photoUrl: "http://x/leak.jpg", finderContact: "a@b.co",
    } as Record<string, unknown>);
    const blob = `${d.title} ${d.body}`;
    expect(blob).not.toContain("Jane Doe");
    expect(blob).not.toContain("leak.jpg");
    expect(blob).not.toContain("a@b.co");
  });

  it("falls back for an unknown type", () => {
    expect(describeNotification("unknown.type", {}).title).toBe("Notification");
  });
});

describe("emailContent", () => {
  it("derives subject/body from the safe copy", () => {
    const c = emailContent(NOTIFICATION_TYPES.CLAIM_STATUS, {
      referenceCode: "CLM-1", itemCategory: "keys", status: "APPROVED",
    });
    expect(c.subject).toContain("Back2You");
    expect(c.text).toMatch(/approved/i);
  });
});

describe("isExternalChannel", () => {
  it("classifies IN_APP as internal, the rest as external", () => {
    expect(isExternalChannel("IN_APP")).toBe(false);
    for (const c of ["EMAIL", "PUSH", "MESSENGER", "WHATSAPP"]) {
      expect(isExternalChannel(c)).toBe(true);
    }
  });
});
