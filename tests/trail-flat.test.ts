/**
 * The head's path (src/trail.ts): where an arc length behind the head lies on a path with a corner,
 * worked by hand, and the threat posture's curl against the curve its comment states, integrated
 * here by Simpson's rule over 4000 steps, and blended linearly between the samples it is tabulated at.
 */
import { profile } from "./path-profile.js";
import { describe, expect, test } from "vitest";
import { REAR_ANGLE, REAR_PIVOT, Trail, newPathPoint, newPose } from "../src/trail.js";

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
    // 460 points 0.03 apart: the last is 13.8 back, halfway along the last segment is 13.785 back, and past
    // the last point the path holds there
    t.point(13.785, out);
    expect(out.x).toBeCloseTo(1 - 13.785, 9);
    for (const s of [13.8, 14, 50]) {
      t.point(s, out);
      expect(out.x).toBeCloseTo(1 - 13.8, 9);
      expect(out.z).toBeCloseTo(2, 9);
    }
  });
});

describe("the threat posture's curl", () => {
  // the angle the body makes to level at arc length s fully reared: REAR_ANGLE at the head easing to 0
  // at REAR_PIVOT by smoothstep (3t^2 - 2t^3); the body keeps its length, each bit of it going cos up
  // the path and sin up off it, from the pivot forward
  const angle = (s: number): number => { const t = 1 - s / REAR_PIVOT; return REAR_ANGLE * t * t * (3 - 2 * t); };
  const simpson = (f: (s: number) => number, a: number, b: number): number => {
    const n = 4000, h = (b - a) / n;
    let sum = f(a) + f(b);
    for (let k = 1; k < n; k++) sum += (k % 2 === 1 ? 4 : 2) * f(a + k * h);
    return (sum * h) / 3;
  };
  const lift = (s: number): number => simpson(t => Math.sin(angle(t)), s, REAR_PIVOT);
  const along = (s: number): number => REAR_PIVOT - simpson(t => Math.cos(angle(t)), s, REAR_PIVOT);

  // the trail tabulates 64 samples and blends between them; 2e-3 is ten times the midpoint rule's and
  // the blend's error over 64 steps of this curve
  test("lifts, draws back and tilts the body along the curve, and lies flat from the pivot on", () => {
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL), pose = newPose();
    t.rear = 1;
    for (let k = 1; k < 100; k++) {
      const s = (k / 100) * REAR_PIVOT;
      expect(Math.abs(t.liftAt(s) - lift(s))).toBeLessThan(2e-3);
      t.pose(s, pose);
      // the head faces +z from the origin, so the path's arc length a is at z = -a
      expect(Math.abs(-pose.z - along(s))).toBeLessThan(2e-3);
      expect(Math.abs(Math.atan2(pose.fwd.y, Math.hypot(pose.fwd.x, pose.fwd.z)) - angle(s))).toBeLessThan(2e-3);
    }
    for (const s of [REAR_PIVOT, 3]) expect(t.liftAt(s)).toBe(0);
  });

  test("blends each lift linearly between its 64 samples, and runs on through each sample with no step", () => {
    // halfway between two samples the lift is their mean, and a nanometre either side of a sample it
    // moves no more than its slope (under 1) allows
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL), ds = REAR_PIVOT / 64;
    t.rear = 1;
    for (let k = 0; k < 64; k++) {
      expect(t.liftAt((k + 0.5) * ds)).toBeCloseTo((t.liftAt(k * ds) + t.liftAt((k + 1) * ds)) / 2, 12);
      expect(Math.abs(t.liftAt(k * ds + 1e-9) - t.liftAt(k * ds - 1e-9))).toBeLessThan(2e-9);
    }
  });

  test("ahead of the head runs straight on at the head's angle", () => {
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL), pose = newPose();
    t.rear = 1;
    for (const s of [-0.4, -0.1]) {
      expect(Math.abs(t.liftAt(s) - (lift(0) - s * Math.sin(REAR_ANGLE)))).toBeLessThan(2e-3);
      t.pose(s, pose);
      expect(Math.abs(-pose.z - (along(0) + s * Math.cos(REAR_ANGLE)))).toBeLessThan(2e-3);
      expect(Math.abs(Math.atan2(pose.fwd.y, Math.hypot(pose.fwd.x, pose.fwd.z)) - REAR_ANGLE)).toBeLessThan(2e-3);
    }
  });

  test("standing, the body lies on its path", () => {
    const t = new Trail({ x: 0, y: 0, z: 0 }, 0, LEVEL);
    expect([0.5, 1, 2].map(s => t.liftAt(s))).toStrictEqual([0, 0, 0]);
  });
});
