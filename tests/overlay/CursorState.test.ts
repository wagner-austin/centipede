/**
 * Unit tests for :class:`CursorState` + the pure ``clamp`` helper.
 */

import { describe, expect, it } from "vitest";
import { CursorState, clamp } from "../../src/overlay/CursorState.js";

describe("clamp", () => {
  it("returns the value when in-range", () => {
    expect(clamp(0.42, 0, 1)).toBe(0.42);
  });

  it("clamps below-min to the min", () => {
    expect(clamp(-0.1, 0, 1)).toBe(0);
  });

  it("clamps above-max to the max", () => {
    expect(clamp(1.7, 0, 1)).toBe(1);
  });

  it("returns the min at the exact low boundary", () => {
    expect(clamp(0, 0, 1)).toBe(0);
  });

  it("returns the max at the exact high boundary", () => {
    expect(clamp(1, 0, 1)).toBe(1);
  });
});

describe("CursorState", () => {
  it("starts at (0.5, 0.5) — the screen centre", () => {
    const cursor = new CursorState();
    expect(cursor.peek()).toEqual({ x: 0.5, y: 0.5 });
  });

  it("translate adds the delta and clamps into [0, 1]", () => {
    const cursor = new CursorState();
    cursor.translate(0.1, -0.2);
    expect(cursor.peek()).toEqual({ x: 0.6, y: 0.3 });
  });

  it("continues relative movement from a direct pointer position", () => {
    const cursor = new CursorState();
    cursor.setPosition(.2, .8);
    cursor.translate(.1, -.2);
    expect(cursor.peek()).toEqual({ x: expect.closeTo(.3, 10), y: expect.closeTo(.6, 10) });
    cursor.setPosition(2, -1);
    expect(cursor.peek()).toEqual({ x: 1, y: 0 });
  });

  it("translate clamps at the upper edge on both axes", () => {
    const cursor = new CursorState();
    cursor.translate(0.9, 0.9);
    // 0.5 + 0.9 = 1.4 → clamped to 1
    expect(cursor.peek()).toEqual({ x: 1, y: 1 });
  });

  it("translate clamps at the lower edge on both axes", () => {
    const cursor = new CursorState();
    cursor.translate(-1, -1);
    expect(cursor.peek()).toEqual({ x: 0, y: 0 });
  });
});
