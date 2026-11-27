/**
 * Type predicates, the read* soft accessors, and the asOptional*
 * siblings.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  asOptionalBoolean,
  asOptionalNumber,
  asOptionalString,
  describeType,
  isRecord,
  readBoolean,
  readNumber,
  readString,
  readStringArray,
  requireRecord,
  tryString,
} from "../../src/validation/index.js";

describe("isRecord", () => {
  it("returns true for plain objects", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
  });

  it("returns false for null", () => {
    expect(isRecord(null)).toBe(false);
  });

  it("returns false for arrays", () => {
    expect(isRecord([])).toBe(false);
  });

  it("returns false for primitives", () => {
    expect(isRecord("string")).toBe(false);
    expect(isRecord(42)).toBe(false);
    expect(isRecord(true)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
  });
});

describe("describeType", () => {
  // The whole point of this helper is the two cases `typeof` gets
  // wrong. A NetFile decode failure reading "got object" on
  // 2026-08-26 was a null, and the wrong word cost more time than
  // the wrong type did.
  it("names null 'null', not 'object'", () => {
    expect(describeType(null)).toBe("null");
  });

  it("names an array 'array', not 'object'", () => {
    expect(describeType([])).toBe("array");
    expect(describeType([1, 2])).toBe("array");
  });

  it("falls through to typeof for everything else", () => {
    expect(describeType({})).toBe("object");
    expect(describeType("s")).toBe("string");
    expect(describeType(1)).toBe("number");
    expect(describeType(true)).toBe("boolean");
    expect(describeType(undefined)).toBe("undefined");
    expect(describeType(1n)).toBe("bigint");
  });

  it("reaches the decode-error messages that use it", () => {
    const r = tryString(null, "field");
    if (r.ok) {
      throw new Error("expected tryString(null) to fail");
    }
    expect(r.error).toBe("field must be a string, got null");
  });
});

describe("requireRecord", () => {
  it("returns the value when it is a record", () => {
    const obj = { key: "value" };
    expect(requireRecord(obj, "ctx")).toBe(obj);
  });

  it("throws for null with context-aware message", () => {
    expect(() => requireRecord(null, "keycloak_user")).toThrow(
      "keycloak_user must be an object",
    );
  });

  it("throws for array with context-aware message", () => {
    expect(() => requireRecord([], "db_user")).toThrow(
      "db_user must be an object",
    );
  });

  it("throws for primitive with context-aware message", () => {
    expect(() => requireRecord("str", "response")).toThrow(
      "response must be an object",
    );
    expect(() => requireRecord(42, "event")).toThrow("event must be an object");
  });

  it("throws for undefined with context-aware message", () => {
    expect(() => requireRecord(undefined, "payload")).toThrow(
      "payload must be an object",
    );
  });
});

describe("readString", () => {
  it("returns the string value for string fields", () => {
    expect(readString({ name: "Alice" }, "name")).toBe("Alice");
  });

  it("returns null for missing keys", () => {
    expect(readString({}, "name")).toBeNull();
  });

  it("converts Date objects to ISO strings (Postgres timestamps)", () => {
    const date = new Date("2026-03-21T03:28:04.219Z");
    expect(readString({ created_at: date }, "created_at")).toBe(
      "2026-03-21T03:28:04.219Z",
    );
  });

  it("returns null for non-string values", () => {
    expect(readString({ name: 42 }, "name")).toBeNull();
  });

  it("returns null for null values", () => {
    expect(readString({ name: null }, "name")).toBeNull();
  });
});

describe("readNumber", () => {
  it("returns the number value for number fields", () => {
    expect(readNumber({ age: 25 }, "age")).toBe(25);
  });

  it("returns null for missing keys", () => {
    expect(readNumber({}, "age")).toBeNull();
  });

  it("parses string-encoded numbers (Postgres bigint)", () => {
    expect(readNumber({ age: "25" }, "age")).toBe(25);
  });

  it("returns null for non-numeric strings", () => {
    expect(readNumber({ age: "abc" }, "age")).toBeNull();
  });

  it("returns null for null values", () => {
    expect(readNumber({ age: null }, "age")).toBeNull();
  });
});

describe("readBoolean", () => {
  it("returns the boolean value for boolean fields", () => {
    expect(readBoolean({ active: true }, "active")).toBe(true);
    expect(readBoolean({ active: false }, "active")).toBe(false);
  });

  it("returns null for missing keys", () => {
    expect(readBoolean({}, "active")).toBeNull();
  });

  it("returns null for non-boolean values", () => {
    expect(readBoolean({ active: "true" }, "active")).toBeNull();
  });

  it("returns null for null values", () => {
    expect(readBoolean({ active: null }, "active")).toBeNull();
  });
});

describe("readStringArray", () => {
  it("returns the string array for array fields", () => {
    expect(readStringArray({ tags: ["a", "b"] }, "tags")).toEqual(["a", "b"]);
  });

  it("drops non-string elements", () => {
    expect(readStringArray({ tags: ["a", 42, "b"] }, "tags")).toEqual([
      "a",
      "b",
    ]);
  });

  it("returns null for missing keys", () => {
    expect(readStringArray({}, "tags")).toBeNull();
  });

  it("returns null for non-array values", () => {
    expect(readStringArray({ tags: "not-array" }, "tags")).toBeNull();
  });
});

describe("asOptionalString", () => {
  it("returns the string when value is a string", () => {
    expect(asOptionalString("hi")).toBe("hi");
    expect(asOptionalString("")).toBe("");
  });

  it("returns undefined for non-strings", () => {
    expect(asOptionalString(42)).toBeUndefined();
    expect(asOptionalString(null)).toBeUndefined();
    expect(asOptionalString(undefined)).toBeUndefined();
    expect(asOptionalString(true)).toBeUndefined();
    expect(asOptionalString({})).toBeUndefined();
  });
});

describe("asOptionalNumber", () => {
  it("returns the number when value is a finite number", () => {
    expect(asOptionalNumber(42)).toBe(42);
    expect(asOptionalNumber(0)).toBe(0);
    expect(asOptionalNumber(-3.14)).toBe(-3.14);
  });

  it("returns undefined for NaN", () => {
    expect(asOptionalNumber(Number.NaN)).toBeUndefined();
  });

  it("returns undefined for non-numbers", () => {
    expect(asOptionalNumber("42")).toBeUndefined();
    expect(asOptionalNumber(null)).toBeUndefined();
    expect(asOptionalNumber(undefined)).toBeUndefined();
    expect(asOptionalNumber(true)).toBeUndefined();
  });
});

describe("asOptionalBoolean", () => {
  it("returns the boolean when value is a boolean", () => {
    expect(asOptionalBoolean(true)).toBe(true);
    expect(asOptionalBoolean(false)).toBe(false);
  });

  it("returns undefined for non-booleans", () => {
    expect(asOptionalBoolean("true")).toBeUndefined();
    expect(asOptionalBoolean(1)).toBeUndefined();
    expect(asOptionalBoolean(null)).toBeUndefined();
    expect(asOptionalBoolean(undefined)).toBeUndefined();
  });
});
