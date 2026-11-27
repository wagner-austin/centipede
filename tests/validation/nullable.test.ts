/**
 * The nullable and optional require* variants.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  requireNullableBoolean,
  requireNullableDate,
  requireNullableNumber,
  requireNullableString,
  requireOptionalDate,
  requireOptionalNumber,
  requireOptionalString,
} from "../../src/validation/index.js";

describe("requireNullableDate", () => {
  it("returns null when value is null", () => {
    expect(requireNullableDate(null, "field")).toBeNull();
  });

  it("returns the Date when value is a Date instance", () => {
    const d = new Date(2026, 0, 1);
    expect(requireNullableDate(d, "field")).toBe(d);
  });

  it("parses an ISO string via requireDate", () => {
    const r = requireNullableDate("2026-01-01T00:00:00.000Z", "field");
    expect(r).toBeInstanceOf(Date);
  });

  it("throws when value is undefined", () => {
    expect(() => requireNullableDate(undefined, "field")).toThrow();
  });
});

describe("requireNullableString", () => {
  it("returns null when value is null", () => {
    expect(requireNullableString(null, "field")).toBeNull();
  });

  it("returns the string when value is a string", () => {
    expect(requireNullableString("hi", "field")).toBe("hi");
  });

  it("throws when value is a non-string non-null", () => {
    expect(() => requireNullableString(42, "field")).toThrow();
  });

  it("THROWS on undefined — the distinction from requireOptionalString", () => {
    // The defect this pair was lifted to fix: twelve client modules
    // hand-rolled this decoder under two names with two different
    // answers to exactly this input, so an omitted JSON field threw in
    // some clients and decoded to null in others. Nullable = null only.
    expect(() => requireNullableString(undefined, "field")).toThrow();
  });
});

describe("requireNullableNumber", () => {
  it("returns null when value is null", () => {
    expect(requireNullableNumber(null, "field")).toBeNull();
  });

  it("returns the number when value is a number", () => {
    expect(requireNullableNumber(7, "field")).toBe(7);
  });

  it("throws when value is a non-number non-null", () => {
    expect(() => requireNullableNumber("7", "field")).toThrow();
  });

  it("THROWS on undefined — the distinction from requireOptionalNumber", () => {
    expect(() => requireNullableNumber(undefined, "field")).toThrow();
  });
});

describe("requireNullableBoolean", () => {
  it("returns null when value is null", () => {
    // The tri-state is the point: "could not determine" and "false" are
    // different answers wherever the source can fail to measure something.
    // fleet-mcp's node probe reports null for an ACL it could not read, and
    // folding that to false would render an unknown as a definite finding.
    expect(requireNullableBoolean(null, "field")).toBeNull();
  });

  it("returns the boolean when value is a boolean", () => {
    expect(requireNullableBoolean(true, "field")).toBe(true);
    expect(requireNullableBoolean(false, "field")).toBe(false);
  });

  it("throws when value is a non-boolean non-null", () => {
    expect(() => requireNullableBoolean("true", "field")).toThrow();
    expect(() => requireNullableBoolean(0, "field")).toThrow();
  });

  it("THROWS on undefined, matching its nullable siblings", () => {
    expect(() => requireNullableBoolean(undefined, "field")).toThrow();
  });

  it("names the field in the error message", () => {
    expect(() => requireNullableBoolean("yes", "sshd.inheritanceDisabled")).toThrow(
      /sshd\.inheritanceDisabled/,
    );
  });
});

describe("requireOptionalString", () => {
  it("returns null when value is null", () => {
    expect(requireOptionalString(null, "field")).toBeNull();
  });

  it("RETURNS NULL on undefined — the distinction from requireNullableString", () => {
    expect(requireOptionalString(undefined, "field")).toBeNull();
  });

  it("returns the string when value is a string", () => {
    expect(requireOptionalString("hi", "field")).toBe("hi");
  });

  it("still throws on a present, non-null, wrong-typed value", () => {
    // Tolerating absence must not tolerate a type error — that would
    // turn a malformed payload into a silent null.
    expect(() => requireOptionalString(42, "field")).toThrow();
  });
});

describe("requireOptionalDate", () => {
  it("returns null when value is null", () => {
    expect(requireOptionalDate(null, "field")).toBeNull();
  });

  it("RETURNS NULL on undefined — the distinction from requireNullableDate", () => {
    expect(requireOptionalDate(undefined, "field")).toBeNull();
  });

  it("returns the Date when value is a Date", () => {
    const d = new Date("2026-04-15T00:00:00.000Z");
    expect(requireOptionalDate(d, "field")?.toISOString()).toBe(
      "2026-04-15T00:00:00.000Z",
    );
  });

  it("still throws on a present, non-null, non-date value", () => {
    expect(() => requireOptionalDate({}, "field")).toThrow();
  });
});

describe("requireOptionalNumber", () => {
  it("returns null when value is null", () => {
    expect(requireOptionalNumber(null, "field")).toBeNull();
  });

  it("RETURNS NULL on undefined — the distinction from requireNullableNumber", () => {
    expect(requireOptionalNumber(undefined, "field")).toBeNull();
  });

  it("returns the number when value is a number", () => {
    expect(requireOptionalNumber(7, "field")).toBe(7);
  });

  it("still throws on a present, non-null, wrong-typed value", () => {
    expect(() => requireOptionalNumber("7", "field")).toThrow();
  });
});
