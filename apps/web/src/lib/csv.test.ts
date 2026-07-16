import { describe, expect, it } from "vitest";

import { csvField } from "./csv";

/**
 * CSV escaping — RFC-4180 quoting + formula-injection neutralization (CWE-1236),
 * the security-relevant half of the inventory CSV export (issue #8 review).
 */

describe("csvField — RFC-4180 quoting", () => {
  it("leaves a plain value untouched", () => {
    expect(csvField("Blue backpack")).toBe("Blue backpack");
  });

  it("quotes and doubles quotes for values containing comma/quote/newline", () => {
    expect(csvField("a,b")).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("line1\nline2")).toBe('"line1\nline2"');
  });

  it("renders null/undefined as empty and Dates as ISO", () => {
    expect(csvField(null)).toBe("");
    expect(csvField(undefined)).toBe("");
    expect(csvField(new Date("2026-07-15T09:00:00.000Z"))).toBe(
      "2026-07-15T09:00:00.000Z",
    );
  });
});

describe("csvField — formula-injection neutralization (CWE-1236)", () => {
  it("prefixes a leading formula trigger with an apostrophe", () => {
    expect(csvField("=HYPERLINK(\"http://evil\",\"x\")")).toBe(
      "\"'=HYPERLINK(\"\"http://evil\"\",\"\"x\"\")\"",
    );
    expect(csvField("+1")).toBe("'+1");
    expect(csvField("-2")).toBe("'-2");
    expect(csvField("@cmd")).toBe("'@cmd");
  });

  it("neutralizes the classic DDE payload (no RFC special chars, so not quoted)", () => {
    // `=cmd|'/c calc'!A1` contains none of `" , \n \r`, so RFC quoting alone
    // would emit it verbatim — the leading apostrophe is what defuses it.
    const out = csvField("=cmd|'/c calc'!A1");
    expect(out).toBe("'=cmd|'/c calc'!A1");
  });

  it("does NOT prefix values that merely CONTAIN a trigger later", () => {
    expect(csvField("a=b")).toBe("a=b");
    expect(csvField("2-3")).toBe("2-3");
  });
});
