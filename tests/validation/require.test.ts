/**
 * The require* family — throw-on-mismatch decoding.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  requireArrayOf,
  requireBigIntCount,
  requireBoolean,
  requireDate,
  requireExecMatch,
  requireIndex,
  requireMatchGroup,
  requireNumber,
  requireRecord,
  requireString,
  requireStringArray,
  requireUuid,
} from "../../src/validation/index.js";

describe("requireString", () => {
  it("returns the value for valid strings", () => {
    expect(requireString("hello", "field")).toBe("hello");
  });

  it("throws for null", () => {
    expect(() => requireString(null, "name")).toThrow("name must be a string");
  });

  it("throws for undefined", () => {
    expect(() => requireString(undefined, "name")).toThrow(
      "name must be a string",
    );
  });

  it("throws for non-string values", () => {
    expect(() => requireString(42, "name")).toThrow("name must be a string");
  });
});

describe("requireNumber", () => {
  it("returns the value for valid numbers", () => {
    expect(requireNumber(42, "count")).toBe(42);
  });

  it("throws for null", () => {
    expect(() => requireNumber(null, "count")).toThrow(
      "count must be a number",
    );
  });

  it("throws for undefined", () => {
    expect(() => requireNumber(undefined, "count")).toThrow(
      "count must be a number",
    );
  });

  it("throws for NaN", () => {
    expect(() => requireNumber(NaN, "count")).toThrow(
      "count must be a number",
    );
  });

  it("throws for non-number values", () => {
    expect(() => requireNumber("42", "count")).toThrow(
      "count must be a number",
    );
  });
});

describe("requireBigIntCount", () => {
  it("returns numbers that are non-negative safe integers", () => {
    expect(requireBigIntCount(0, "count")).toBe(0);
    expect(requireBigIntCount(42, "count")).toBe(42);
    expect(requireBigIntCount(Number.MAX_SAFE_INTEGER, "count")).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });

  it("returns parsed values for digit-only strings", () => {
    expect(requireBigIntCount("0", "count")).toBe(0);
    expect(requireBigIntCount("1", "count")).toBe(1);
    expect(requireBigIntCount("9007199254740991", "count")).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });

  it("throws for negative numbers", () => {
    expect(() => requireBigIntCount(-1, "count")).toThrow(
      "count must be a non-negative safe integer",
    );
  });

  it("throws for fractional numbers", () => {
    expect(() => requireBigIntCount(1.5, "count")).toThrow(
      "count must be a non-negative safe integer",
    );
  });

  it("throws for NaN", () => {
    expect(() => requireBigIntCount(NaN, "count")).toThrow(
      "count must be a non-negative safe integer",
    );
  });

  it("throws for Infinity", () => {
    expect(() => requireBigIntCount(Infinity, "count")).toThrow(
      "count must be a non-negative safe integer",
    );
  });

  it("throws for numbers above MAX_SAFE_INTEGER", () => {
    expect(() => requireBigIntCount(Number.MAX_SAFE_INTEGER + 1, "count")).toThrow(
      "count must be a non-negative safe integer",
    );
  });

  it("throws for strings with leading zeros", () => {
    expect(() => requireBigIntCount("01", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for strings with sign", () => {
    expect(() => requireBigIntCount("+1", "count")).toThrow(
      "count must be a non-negative integer string",
    );
    expect(() => requireBigIntCount("-1", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for fractional strings", () => {
    expect(() => requireBigIntCount("1.5", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for strings with whitespace", () => {
    expect(() => requireBigIntCount(" 1", "count")).toThrow(
      "count must be a non-negative integer string",
    );
    expect(() => requireBigIntCount("1 ", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for empty string", () => {
    expect(() => requireBigIntCount("", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for non-numeric strings", () => {
    expect(() => requireBigIntCount("abc", "count")).toThrow(
      "count must be a non-negative integer string",
    );
  });

  it("throws for digit strings exceeding MAX_SAFE_INTEGER", () => {
    expect(() => requireBigIntCount("9007199254740993", "count")).toThrow(
      "count exceeds Number.MAX_SAFE_INTEGER",
    );
  });

  it("throws for null", () => {
    expect(() => requireBigIntCount(null, "count")).toThrow(
      "count must be a string or number",
    );
  });

  it("throws for undefined", () => {
    expect(() => requireBigIntCount(undefined, "count")).toThrow(
      "count must be a string or number",
    );
  });

  it("throws for boolean", () => {
    expect(() => requireBigIntCount(true, "count")).toThrow(
      "count must be a string or number",
    );
  });

  it("throws for object", () => {
    expect(() => requireBigIntCount({}, "count")).toThrow(
      "count must be a string or number",
    );
  });

  it("throws for array", () => {
    expect(() => requireBigIntCount([1], "count")).toThrow(
      "count must be a string or number",
    );
  });
});

describe("requireBoolean", () => {
  it("returns the value for valid booleans", () => {
    expect(requireBoolean(true, "active")).toBe(true);
    expect(requireBoolean(false, "active")).toBe(false);
  });

  it("throws for null", () => {
    expect(() => requireBoolean(null, "active")).toThrow(
      "active must be a boolean",
    );
  });

  it("throws for undefined", () => {
    expect(() => requireBoolean(undefined, "active")).toThrow(
      "active must be a boolean",
    );
  });

  it("throws for non-boolean values", () => {
    expect(() => requireBoolean("true", "active")).toThrow(
      "active must be a boolean",
    );
  });
});

describe("requireUuid", () => {
  it("returns the value for valid UUIDs", () => {
    const uuid = "2e137b5f-f77f-4b42-9c33-ce818d0451ea";
    expect(requireUuid(uuid, "id")).toBe(uuid);
  });

  it("throws for non-UUID strings", () => {
    expect(() => requireUuid("not-a-uuid", "id")).toThrow("id must be a UUID");
  });

  it("throws for non-strings", () => {
    expect(() => requireUuid(42, "id")).toThrow("id must be a string");
  });
});

describe("requireStringArray", () => {
  it("returns the value for valid string arrays", () => {
    expect(requireStringArray(["a", "b"], "tags")).toEqual(["a", "b"]);
  });

  it("returns empty array for empty input", () => {
    expect(requireStringArray([], "tags")).toEqual([]);
  });

  it("throws for non-arrays", () => {
    expect(() => requireStringArray("not-array", "tags")).toThrow(
      "tags must be an array",
    );
  });

  it("throws for arrays with non-string elements", () => {
    expect(() => requireStringArray(["a", 42], "tags")).toThrow(
      "tags[1] must be a string",
    );
  });
});

describe("requireArrayOf", () => {
  /** Element decoder under test: a record carrying a numeric ``port``. */
  function decodePort(item: unknown, itemField: string): number {
    return requireNumber(requireRecord(item, itemField)["port"], `${itemField}.port`);
  }

  it("decodes every element in order and freezes the result", () => {
    const ports = requireArrayOf([{ port: 22 }, { port: 5037 }], "listeners", decodePort);
    expect(ports).toEqual([22, 5037]);
    expect(Object.isFrozen(ports)).toBe(true);
  });

  it("returns an empty frozen array for an empty input", () => {
    const ports = requireArrayOf([], "listeners", decodePort);
    expect(ports).toEqual([]);
    expect(Object.isFrozen(ports)).toBe(true);
  });

  it("names the value's type when it is not an array", () => {
    expect(() => requireArrayOf({ port: 22 }, "listeners", decodePort)).toThrow(
      "listeners must be an array, got object",
    );
  });

  it("hands each element its indexed field name, so a failure names the element", () => {
    expect(() =>
      requireArrayOf([{ port: 22 }, { port: "22" }], "listeners", decodePort),
    ).toThrow("listeners[1].port must be a number");
  });
});

describe("requireDate", () => {
  it("returns Date objects as-is", () => {
    const date = new Date("2026-03-21T03:28:04.219Z");
    expect(requireDate(date, "created_at")).toBe(date);
  });

  it("parses date strings", () => {
    const result = requireDate("2026-03-21T03:28:04.219Z", "created_at");
    expect(result).toBeInstanceOf(Date);
    expect(result.toISOString()).toBe("2026-03-21T03:28:04.219Z");
  });

  it("throws for invalid date strings", () => {
    expect(() => requireDate("not-a-date", "created_at")).toThrow(
      "created_at is not a valid date",
    );
  });

  it("throws for non-date values", () => {
    expect(() => requireDate(42, "created_at")).toThrow(
      "created_at must be a Date or date string",
    );
  });
});

describe("requireMatchGroup", () => {
  it("returns a captured group", () => {
    const match = /(\w+)-(\d+)/.exec("alpha-42");
    expect(match).not.toBeNull();
    expect(requireMatchGroup(requireExecMatch(match, "pair"), 2)).toBe("42");
  });

  it("throws when the group did not participate", () => {
    // An optional group that matched nothing is `undefined`, not "". This is
    // the case `?? ""` used to swallow.
    const match = /(a)(b)?/.exec("a");
    expect(() =>
      requireMatchGroup(requireExecMatch(match, "optional"), 2),
    ).toThrow("regex match group 2 missing");
  });
});

describe("requireExecMatch", () => {
  it("returns the match when the pattern hit", () => {
    const match = /services:/.exec("  services:\n");
    expect(requireExecMatch(match, "compose services block")[0]).toBe(
      "services:",
    );
  });

  it("throws, naming what was being matched, when the pattern missed", () => {
    // The whole point: a miss must be distinguishable from a match of
    // nothing. `?? ""` made those two identical, and in compose-wiring.test.ts
    // the second one silently enumerated zero services.
    expect(() =>
      requireExecMatch(/services:/.exec("no such key"), "compose services block"),
    ).toThrow("compose services block: pattern matched nothing");
  });
});

describe("requireIndex", () => {
  it("returns the element at the position", () => {
    expect(requireIndex(["a", "b", "c"], 1, "parts")).toBe("b");
  });

  it("returns a falsy element rather than treating it as absent", () => {
    // `?? ""` and `|| ""` both destroy a legitimate empty string. Only an
    // `undefined` check distinguishes "the element is empty" from "there is
    // no element", and a split's empty segment is the common real case.
    expect(requireIndex(["", "b"], 0, "segments")).toBe("");
  });

  it("throws with the index and the length when nothing is there", () => {
    expect(() => requireIndex(["only"], 1, "compose split")).toThrow(
      "compose split: no element at index 1 (length 1)",
    );
  });
});
