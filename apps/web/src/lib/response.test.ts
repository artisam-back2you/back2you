import { describe, expect, it } from "vitest";

import { ErrorCode, fail, ok, toErrorResponse } from "./response";

/** Response envelope (SPEC §10) — stable codes, no internal leakage. */
describe("response envelope", () => {
  it("wraps success as { data, error }", () => {
    expect(ok({ x: 1 })).toEqual({ data: { x: 1 }, error: null });
  });

  it("wraps failures with a stable code + safe message", () => {
    expect(fail(ErrorCode.NOT_FOUND, "Resource not found.")).toEqual({
      data: null,
      error: { code: ErrorCode.NOT_FOUND, message: "Resource not found." },
    });
  });

  it("maps a known DAL error to its code + status", () => {
    const dalLike = { code: ErrorCode.FORBIDDEN, httpStatus: 403, message: "Nope." };
    expect(toErrorResponse(dalLike)).toEqual({
      status: 403,
      body: { data: null, error: { code: ErrorCode.FORBIDDEN, message: "Nope." } },
    });
  });

  it("collapses TENANT_SCOPE (a server programming error) to a generic 500", () => {
    const dalLike = {
      code: ErrorCode.TENANT_SCOPE,
      httpStatus: 500,
      message: "SuperAdmin must use an explicit admin function.",
    };
    const res = toErrorResponse(dalLike);
    expect(res.status).toBe(500);
    expect(res.body.error?.code).toBe(ErrorCode.INTERNAL);
    expect(res.body.error?.message).toBe("An unexpected error occurred.");
  });

  it("never leaks internals for unknown throwables", () => {
    const res = toErrorResponse(new Error("SELECT * failed: password=hunter2"));
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({
      code: ErrorCode.INTERNAL,
      message: "An unexpected error occurred.",
    });
  });
});
