/**
 * The head's path (src/trail.ts): where an arc length behind the head lies on a path with a corner,
 * worked by hand.
 */
import { profile } from "./path-profile.js";
import { describe, expect, test } from "vitest";
import { Trail, newPathPoint } from "../src/trail.js";

/** Level ground: the body rides at 0 everywhere. */
const LEVEL = profile([{ z: -100, y: 0 }, { z: 100, y: 0 }]);

describe("a path with a corner", () => {
  // the head starts at the origin facing +z, its points 0.03 apart back along -z; it goes on to
  // (0, 0.3), laying points at z = 0, 0.03 ... 0.27, then turns to (0.3, 0.27), laying them along
  // z = 0.27 at x = 0.03 ... 0.27: back from the head the path runs 0.3 along -x to the corner
  // (0, 0.27), then on along -z, every point 0.03 from the last
  const cornered = (): Trail => {
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL);
    t.advance({ x: 0, y: 0, z: 0.3 });
    t.advance({ x: 0.3, y: 0, z: 0.27 });
    return t;
  };

  test("puts each arc length on its leg, before the corner, past it and between the head and its first point", () => {
    const t = cornered(), out = newPathPoint();
    for (let k = 1; k < 300; k++) {
      const s = k * 0.0077;
      t.point(s, out);
      const [wx, wz] = s <= 0.3 ? [0.3 - s, 0.27] as const : [0, 0.27 - (s - 0.3)] as const;
      expect(out.x).toBeCloseTo(wx, 9);
      expect(out.z).toBeCloseTo(wz, 9);
    }
  });

  test("runs from the head to its first point over the part of a step it moved past that point", () => {
    // the head starts at the origin facing +z, its first point 0.03 behind at (0, -0.03); going on to
    // (0, 0.04) it lays points at z = 0 and 0.03, and its first point is then 0.01 behind it: 0.005 back is
    // halfway to it, and 0.02 back is 0.01 on past it, toward the point at z = 0
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL), out = newPathPoint();
    t.advance({ x: 0, y: 0, z: 0.04 });
    for (const [s, z] of [[0.005, 0.035], [0.02, 0.02], [0.04, 0]] as const) {
      t.point(s, out);
      expect(out.x).toBe(0);
      expect(out.z).toBeCloseTo(z, 12);
    }
  });

  test("runs on ahead of the head along its heading, and holds the last point past the end", () => {
    const t = new Trail({ x: 1, y: 0, z: 2 }, Math.PI / 2, LEVEL), out = newPathPoint();
    // facing +x: 0.5 ahead is 0.5 further along x
    t.point(-0.5, out);
    expect([out.x, out.z]).toStrictEqual([1.5, 2]);
    // 560 points 0.03 apart: the last is 16.8 back, halfway along the last segment is 16.785 back, and past
    // the last point the path holds there
    t.point(16.785, out);
    expect(out.x).toBeCloseTo(1 - 16.785, 9);
    for (const s of [16.8, 17, 50]) {
      t.point(s, out);
      expect(out.x).toBeCloseTo(1 - 16.8, 9);
      expect(out.z).toBeCloseTo(2, 9);
    }
  });
});
