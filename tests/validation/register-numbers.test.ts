/**
 * The register's number decoders: a positive whole number for every dial
 * and cap, and a percent below 100 for the audit-rate mark (board task
 * 9b0a0db8, A3).
 */

import { describe, expect, it } from "vitest";
import {
  requirePositiveInteger,
  requireThresholdPercent,
} from "../../src/validation/register-numbers.js";

describe("requirePositiveInteger", () => {
  it("accepts a positive whole number and refuses zero, a fraction and a string", () => {
    expect(requirePositiveInteger(3, "f")).toBe(3);
    expect(() => requirePositiveInteger(0, "f")).toThrow("f must be a positive whole number, got 0");
    expect(() => requirePositiveInteger(1.5, "f")).toThrow(
      "f must be a positive whole number, got 1.5",
    );
    expect(() => requirePositiveInteger("3", "f")).toThrow("f must be a number");
  });
});

describe("requireThresholdPercent", () => {
  it("accepts 1 through 99 and refuses 100, which no rate can exceed", () => {
    expect(requireThresholdPercent(1, "p")).toBe(1);
    expect(requireThresholdPercent(99, "p")).toBe(99);
    expect(() => requireThresholdPercent(100, "p")).toThrow(
      "p must be below 100, which no rate can exceed, got 100",
    );
  });

  it("refuses what requirePositiveInteger refuses, in its words", () => {
    expect(() => requireThresholdPercent(0, "p")).toThrow("p must be a positive whole number, got 0");
    expect(() => requireThresholdPercent(12.5, "p")).toThrow(
      "p must be a positive whole number, got 12.5",
    );
  });
});
