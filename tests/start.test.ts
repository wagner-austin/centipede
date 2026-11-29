/**
 * The start (src/start.ts): the game's own pose, and the distance to a starting body worked by hand, for
 * the origin's body and for any pose, the shortest way round the world.
 */
import { describe, expect, test } from "vitest";
import { ORIGIN_START, distToSegment, fromStart, startGap } from "../src/start.js";

describe("the start", () => {
  test("is the head at the origin facing +z", () => {
    expect(ORIGIN_START).toStrictEqual({ x: 0, z: 0, heading: 0 });
  });

  test("measures a point's distance to a segment: across its middle, and past either end to that end", () => {
    expect(distToSegment(3, 4, 0, 0, 0, 10)).toBe(3);
    expect(distToSegment(3, -4, 0, 0, 0, 10)).toBe(5);
    expect(distToSegment(0, 13, 0, 0, 0, 10)).toBe(3);
    expect(distToSegment(1, 1, 0, 0, 2, 2)).toBeCloseTo(0, 12);
  });

  test("lies from z 1 back to -12 along x 0", () => {
    expect(fromStart(2, 0)).toBe(2);
    expect(fromStart(0, 4)).toBe(3);
    expect(fromStart(0, -15)).toBe(3);
  });

  test("of any pose lies from 1 ahead of its head to 12 behind, measured the shortest way round the world", () => {
    // facing +x from (10, 0): the body runs from (11, 0) back to (-2, 0)
    const gap = startGap({ x: 10, z: 0, heading: Math.PI / 2 });
    expect(gap(5, 3)).toBeCloseTo(3, 12);
    expect(gap(14, 4)).toBeCloseTo(5, 12);
    expect(gap(-6, 0)).toBeCloseTo(4, 12);
    // a world width away is the same place
    expect(gap(5 + 2000, 3 - 2000)).toBeCloseTo(3, 9);
    // a head by the wrap edge: (995, 0) facing +x, its nose at 996; a point at -1000 is 4 past it the short way
    expect(startGap({ x: 995, z: 0, heading: Math.PI / 2 })(-1000, 0)).toBeCloseTo(4, 9);
  });
});
