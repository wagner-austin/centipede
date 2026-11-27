/**
 * The world's one hash: stable, spread, and bounded.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import { avalanche32, fnv1a32, hashFraction } from "../../src/world/hash.js";

describe("fnv1a32", () => {
  it("is stable for the same text", () => {
    expect(fnv1a32("alice")).toBe(fnv1a32("alice"));
  });

  it("separates different texts", () => {
    expect(fnv1a32("alice")).not.toBe(fnv1a32("bob"));
  });

  it("returns the offset basis for the empty text", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
  });

  it("matches the published FNV-1a test vector for one letter", () => {
    expect(fnv1a32("a")).toBe(0xe40c292c);
  });

  it("stays an unsigned 32-bit integer", () => {
    for (const text of ["a", "zz", "player-00000001", "\u{1f600}", "crystal-1:angle"]) {
      const hash = fnv1a32(text);
      expect(Number.isInteger(hash)).toBe(true);
      expect(hash).toBeGreaterThanOrEqual(0);
      expect(hash).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe("avalanche32", () => {
  it("is MurmurHash3's finaliser, by its published values, and stays unsigned", () => {
    expect(avalanche32(0)).toBe(0);
    expect(avalanche32(1)).toBe(0x514e28b7);
    for (const input of [0xffffffff, 0x80000000, 0x7fffffff]) {
      expect(avalanche32(input)).toBeGreaterThanOrEqual(0);
      expect(avalanche32(input)).toBeLessThanOrEqual(0xffffffff);
      expect(Number.isInteger(avalanche32(input))).toBe(true);
    }
  });

  it("moves the high bits when only the last character of the input differs", () => {
    // FNV-1a alone leaves these within a few units in their top byte,
    // which put every test rig's players on one spot.
    const [one, three] = [fnv1a32("id-1"), fnv1a32("id-3")];
    expect(Math.abs((one >>> 24) - (three >>> 24))).toBeLessThan(4);
    expect(Math.abs((avalanche32(one) >>> 24) - (avalanche32(three) >>> 24))).toBeGreaterThan(16);
  });
});

describe("hashFraction", () => {
  it("is the avalanched hash scaled into [0, 1)", () => {
    expect(hashFraction("a")).toBe(avalanche32(0xe40c292c) / 0x100000000);
    for (const text of ["", "a", "crystal-7:radius"]) {
      expect(hashFraction(text)).toBeGreaterThanOrEqual(0);
      expect(hashFraction(text)).toBeLessThan(1);
    }
  });
});
