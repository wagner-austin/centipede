/**
 * isMember, requireMember and tryMember: narrowing a wire string to a
 * string enum.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  isMember,
  requireMember,
  tryMember,
} from "../../src/validation/index.js";

enum Probe {
  Open = "open",
  Closed = "closed",
}

describe("isMember", () => {
  it("accepts every member's wire string", () => {
    expect(isMember("open", Probe)).toBe(true);
    expect(isMember("closed", Probe)).toBe(true);
  });

  it("rejects a string that is a member NAME rather than a value", () => {
    expect(isMember("Open", Probe)).toBe(false);
  });

  it("rejects a value that is not a string", () => {
    expect(isMember(1, Probe)).toBe(false);
    expect(isMember(null, Probe)).toBe(false);
  });
});

describe("requireMember", () => {
  it("returns the member equal to the wire string", () => {
    const status: Probe = requireMember("closed", "status", Probe);
    expect(status).toBe(Probe.Closed);
  });

  it("names the field, the value and every admitted member on a miss", () => {
    expect(() => requireMember("pending", "status", Probe)).toThrow(
      'status must be one of "open", "closed", got "pending"',
    );
  });

  it("names the type rather than the value for a non-string", () => {
    expect(() => requireMember(null, "status", Probe)).toThrow(
      'status must be one of "open", "closed", got null',
    );
    expect(() => requireMember(["open"], "status", Probe)).toThrow(
      'status must be one of "open", "closed", got array',
    );
  });
});

describe("tryMember", () => {
  it("returns decodeOk with the member equal to the wire string", () => {
    expect(tryMember("open", "status", Probe)).toStrictEqual({ ok: true, value: Probe.Open });
  });

  it("returns decodeErr with requireMember's exact message on a miss", () => {
    expect(tryMember("pending", "status", Probe)).toStrictEqual({
      ok: false,
      error: 'status must be one of "open", "closed", got "pending"',
    });
    expect(tryMember(7, "status", Probe)).toStrictEqual({
      ok: false,
      error: 'status must be one of "open", "closed", got number',
    });
  });
});
