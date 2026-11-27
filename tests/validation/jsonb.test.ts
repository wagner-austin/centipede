/**
 * Decoding a Postgres jsonb column into an object.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  parseJsonbObject,
} from "../../src/validation/index.js";

describe("parseJsonbObject", () => {
  it("returns the object for valid objects", () => {
    expect(parseJsonbObject({ a: 1 })).toEqual({ a: 1 });
  });

  it("returns empty object for null", () => {
    expect(parseJsonbObject(null)).toEqual({});
  });

  it("returns empty object for non-objects", () => {
    expect(parseJsonbObject("string")).toEqual({});
    expect(parseJsonbObject(42)).toEqual({});
  });
});
