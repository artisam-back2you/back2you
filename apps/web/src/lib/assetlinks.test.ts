import { describe, expect, it } from "vitest";

import { buildAssetLinks } from "@/lib/assetlinks";

describe("buildAssetLinks", () => {
  it("returns an empty statement list when nothing is configured", () => {
    expect(buildAssetLinks(undefined, undefined)).toEqual([]);
  });

  it("returns an empty list when only the package is set (no fingerprints)", () => {
    expect(buildAssetLinks("app.back2you.mobile", undefined)).toEqual([]);
  });

  it("returns an empty list when only fingerprints are set (no package)", () => {
    expect(
      buildAssetLinks(
        undefined,
        "14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5",
      ),
    ).toEqual([]);
  });

  it("builds a well-formed android_app statement when fully configured", () => {
    const fp =
      "14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5";
    expect(buildAssetLinks("app.back2you.mobile", fp)).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "app.back2you.mobile",
          sha256_cert_fingerprints: [fp],
        },
      },
    ]);
  });

  it("splits comma-separated fingerprints, trimming whitespace and dropping empties", () => {
    const a =
      "14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5";
    const b =
      "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
    const statements = buildAssetLinks(
      "app.back2you.mobile",
      ` ${a} , ${b} ,, `,
    );
    expect(statements).toHaveLength(1);
    expect(statements[0]?.target.sha256_cert_fingerprints).toEqual([a, b]);
  });

  it("normalizes fingerprints to uppercase (Digital Asset Links canonical form)", () => {
    const lower =
      "14:6d:e9:83:c5:73:06:50:d8:ee:b9:95:2f:34:fc:64:16:a0:83:42:e6:1d:be:a8:8a:04:96:b2:3f:cf:44:e5";
    const statements = buildAssetLinks("app.back2you.mobile", lower);
    expect(statements[0]?.target.sha256_cert_fingerprints).toEqual([
      lower.toUpperCase(),
    ]);
  });

  it("returns an empty list when the fingerprint list is only separators/whitespace", () => {
    expect(buildAssetLinks("app.back2you.mobile", " , ,, ")).toEqual([]);
  });
});
