import { describe, expect, it } from "vitest";

import { isSameOrigin } from "./http";

function req(headers: Record<string, string>): Request {
  return new Request("http://app.example/api/uploads/presign", {
    method: "POST",
    headers,
  });
}

describe("isSameOrigin (CSRF guard)", () => {
  it("accepts a same-origin Origin matching Host", () => {
    expect(
      isSameOrigin(req({ origin: "http://app.example", host: "app.example" })),
    ).toBe(true);
  });

  it("rejects a cross-origin Origin", () => {
    expect(
      isSameOrigin(req({ origin: "http://evil.example", host: "app.example" })),
    ).toBe(false);
  });

  it("trusts Sec-Fetch-Site: same-origin", () => {
    expect(
      isSameOrigin(req({ "sec-fetch-site": "same-origin", host: "app.example" })),
    ).toBe(true);
  });

  it("rejects Sec-Fetch-Site: cross-site with a foreign Origin", () => {
    expect(
      isSameOrigin(
        req({
          "sec-fetch-site": "cross-site",
          origin: "http://evil.example",
          host: "app.example",
        }),
      ),
    ).toBe(false);
  });

  it("allows a request with neither Origin nor cross-site signal (server-to-server)", () => {
    expect(isSameOrigin(req({ host: "app.example" }))).toBe(true);
  });
});
