/**
 * Unit tests for the haptic-pattern catalogue.
 *
 * The catalogue is pure data; the tests assert (a) the named
 * recipes resolve to the expected shape, (b) the catalogue is
 * exhaustive of the :type:`HapticPatternName` union.
 */

import { describe, it, expect } from "vitest";
import {
  HAPTIC_PATTERNS,
  HapticPatternName,
} from "../../src/services/HapticPatterns.js";

const EVERY_NAME: readonly HapticPatternName[] = [
  HapticPatternName.Pop,
  HapticPatternName.Error,
  HapticPatternName.Success,
  HapticPatternName.Loot,
  HapticPatternName.GameOver,
];

describe("HAPTIC_PATTERNS catalogue", () => {
  it("pop is a single short pulse", () => {
    expect(HAPTIC_PATTERNS.pop).toBe(50);
  });

  it("error is a double-buzz array", () => {
    expect(HAPTIC_PATTERNS.error).toEqual([50, 100, 50]);
  });

  it("success is a short fanfare array", () => {
    expect(HAPTIC_PATTERNS.success).toEqual([50, 50, 50, 50, 100]);
  });

  it("loot is the shortest single pulse (most-spammed input)", () => {
    expect(HAPTIC_PATTERNS.loot).toBe(35);
    const popValue = HAPTIC_PATTERNS.pop;
    if (typeof popValue !== "number") {
      throw new Error("pop must be a single-number pulse per the catalogue spec");
    }
    expect(HAPTIC_PATTERNS.loot).toBeLessThan(popValue);
  });

  it("gameOver is the long mournful pattern", () => {
    expect(HAPTIC_PATTERNS.gameOver).toEqual([100, 50, 100, 50, 300]);
  });

  it("catalogue is exhaustive of the HapticPatternName union", () => {
    expect(Object.keys(HAPTIC_PATTERNS).sort()).toEqual(
      [...EVERY_NAME].sort(),
    );
  });
});
