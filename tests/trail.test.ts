/**
 * The head's path on the surface it lies on (board task 389b1076), worked against profiles whose
 * nearest point is exact (path-profile.ts): a straight path on level ground and on a slope, measured
 * along the surface; points laid as the head climbs, round a sharp bend and across a corner; and a
 * head stepping along its forward up a box's wall, over its convex lip, across its top, turning there
 * and coming back down, its forward carried across each change of the way out, every point of the path
 * on the surface and its frame square to it.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BODY_H } from "../src/dimensions.js";
import { newSurfaceHit } from "../src/surface.js";
import { PATH_LIFT, STEP, Trail, newPathPoint, newPose, type PathPoint } from "../src/trail.js";
import { held } from "../src/util.js";
import { profile } from "./path-profile.js";

const FAR = 100;
const level = profile([{ z: -FAR, y: 0.25 }, { z: FAR, y: 0.25 }]);
// the surface rises 0.5 for each 1 along z: a path along z is sqrt(1.25) long for each 1 in plan, so
// arc length s lies s / sqrt(1.25) back in plan and s / sqrt(1.25) / 2 lower
const slope = profile([{ z: -FAR, y: -FAR / 2 }, { z: FAR, y: FAR / 2 }]);
const run = Math.sqrt(1.25);

describe("a straight trail", () => {
  // 460 points 0.03 apart on level ground (test claim 253a24ad, upheld on board task 389b1076: the
  // path's arc is measured along the surface, so is not its length in plan): 13.8 of path behind it
  const trail = new Trail({ x: 0, y: 0.25, z: 0 }, 0, level);
  const point = (s: number): number[] => { const p = trail.point(s, newPathPoint()); return [p.x, p.z]; };

  test("runs back along -z from a head facing +z", () => {
    expect(point(5)[0]).toBeCloseTo(0, 12);
    expect(point(5)[1]).toBeCloseTo(-5, 9);
    expect(point(13.8)[1]).toBeCloseTo(-13.8, 9);
    expect(trail.heading).toBe(0);
  });

  test("goes on ahead of the head along its heading, and stops at its own end", () => {
    expect(point(-2)).toStrictEqual([0, 2]);
    expect(point(20)[1]).toBeCloseTo(-16.8, 9);
    expect(point(1e9)).toStrictEqual(point(20));
  });

  test("turns about the way out under its head, by the heading it adds on level ground", () => {
    const t = new Trail({ x: 0, y: 0.25, z: 0 }, 0, level);
    t.turn(0.5);
    expect(t.heading).toBeCloseTo(0.5, 12);
    expect(t.fwd.y).toBeCloseTo(0, 12);
  });
});

describe("a trail on a slope", () => {
  test("is measured along the surface, height and all, from a head set down on it", () => {
    const trail = new Trail({ x: 0, y: 0, z: 0 }, 0, slope), p = trail.point(5, newPathPoint());
    expect(p.z).toBeCloseTo(-5 / run, 9);
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.y).toBeCloseTo(-2.5 / run, 9);
    expect([trail.head.x, trail.head.y, trail.head.z].map(v => Math.abs(v))).toStrictEqual([0, 0, 0].map(() => expect.closeTo(0, 12)));
    // the way out of the slope: (0, 1, -0.5) / sqrt(1.25)
    expect([trail.head.nx, trail.head.ny, trail.head.nz].map(v => v * run)).toStrictEqual([0, 1, -0.5].map(v => expect.closeTo(v, 12)));
    // ahead of the head the path goes on up the slope, 2 along it rising 1 for each 2 in plan; past
    // its end it holds its last point, laid 460 steps of 0.03 back along the surface, 13.8 of it
    const ahead = trail.point(-2, newPathPoint()), end = trail.point(1e9, newPathPoint());
    expect(ahead.x).toBe(0);
    expect(ahead.z).toBeCloseTo(2 / run, 9);
    expect(ahead.y).toBeCloseTo(1 / run, 9);
    expect(end.z).toBeCloseTo(-16.8 / run, 9);
    expect(end.y).toBeCloseTo(-8.4 / run, 9);
  });

  test("lays new points on the surface as the head climbs it, each segment a whole arc length behind", () => {
    const trail = new Trail({ x: 0, y: 0, z: 0 }, 0, slope);
    for (let k = 1; k <= 200; k++) trail.advance({ x: 0, y: k * 0.005, z: k * 0.01 });
    // the head stands 2 along z and 1 up; arc 1 behind it is 1 / sqrt(1.25) back in plan
    const p = trail.point(1, newPathPoint());
    expect(p.z).toBeCloseTo(2 - 1 / run, 9);
    expect(p.y).toBeCloseTo(1 - 0.5 / run, 9);
    expect([trail.head.x, trail.head.y, trail.head.z]).toStrictEqual([0, 1, 2].map(v => expect.closeTo(v, 12)));
  });

  test("follows ground that bends sharply, laid in one long advance, as far along it as the curve is long", () => {
    // level to z 1.8, then a quarter circle of radius 1 round (1.8, 1) up to a wall at z 2.8 (drawn as
    // 2000 chords, each short of the arc by under 1e-13), the head jumping from z 0 to the wall's foot
    // in one advance. The ball that sets it down, centred PATH_LIFT over that foot, touches the wall
    // PATH_LIFT up it. Arc length runs along the balls' centres (test claim 85bb3aed, decision
    // 7e66c019): down the wall PATH_LIFT to the bend's top, then round the circle of radius
    // 1 - PATH_LIFT the centre keeps inside the bend, so the centre over the bend's foot, (PATH_LIFT,
    // 1.8), is PATH_LIFT + (1 - PATH_LIFT) pi / 2 behind the head. A chord c of a circle of radius R is
    // short of its arc by under c^3 / (24 R^2); the path's chords between centres are at most 2 STEP
    // long, so together they are short of the arc A = (1 - PATH_LIFT) pi / 2 by under
    // (2 STEP)^2 A / (24 (1 - PATH_LIFT)^2), 3.6e-4.
    const arc = Array.from({ length: 2001 }, (_, k) => ({ z: 1.8 + Math.sin((k / 2000) * Math.PI / 2), y: 1 - Math.cos((k / 2000) * Math.PI / 2) }));
    const bend = profile([{ z: -FAR, y: 0 }, ...arc, { z: 2.8, y: FAR }]);
    const trail = new Trail({ x: 0, y: 0, z: 0 }, 0, bend);
    trail.advance({ x: 0, y: 1, z: 2.8 });
    expect([trail.head.x, trail.head.y, trail.head.z]).toStrictEqual([0, 1 + PATH_LIFT, 2.8].map(v => expect.closeTo(v, 9)));
    const foot = trail.point(PATH_LIFT + (1 - PATH_LIFT) * Math.PI / 2, newPathPoint());
    expect(Math.abs(foot.z + foot.nz * PATH_LIFT - 1.8)).toBeLessThan(1e-3);
    expect(Math.abs(foot.y + foot.ny * PATH_LIFT - PATH_LIFT)).toBeLessThan(1e-3);
  });

  test("keeps its newest point within a step of the head, so a corner just behind it is cut by no more than one step's chord", () => {
    // level to z 1.95, then rising at 45 degrees, the head asked to z 2, 0.05 sqrt(2) up the slope. The
    // ball that sets it down is centred PATH_LIFT over that point, PATH_LIFT / sqrt(2) off the slope,
    // so touches it (PATH_LIFT / 2, PATH_LIFT / 2) on. Arc length runs along the balls' centres (test
    // claim 002f6620, decision 7e66c019): the lines PATH_LIFT off the floor and off the slope meet at
    // (PATH_LIFT, 1.95 - PATH_LIFT tan(pi / 8)), and the head's centre lies 0.05 sqrt(2) +
    // PATH_LIFT (1 - 1 / sqrt(2)) up the slope's line from there, so the point 1 + 0.05 sqrt(2) behind
    // the head lies on the floor at z 0.95 + PATH_LIFT (2 - 3 / sqrt(2)). Each centre lies PATH_LIFT
    // from the surface and the next is asked for within STEP of it, so is pushed out by at most STEP:
    // centres stand at most 2 STEP apart. The one chord across the corner, its legs meeting at 135
    // degrees, is short of them by at most 2 STEP (1 / cos(pi / 8) - 1), and every other chord lies
    // along a line, so the point lies that much farther back at most.
    const corner = profile([{ z: -FAR, y: 0 }, { z: 1.95, y: 0 }, { z: FAR, y: FAR - 1.95 }]);
    const trail = new Trail({ x: 0, y: 0, z: 0 }, 0, corner);
    trail.advance({ x: 0, y: 0.05, z: 2 });
    expect([trail.head.y, trail.head.z]).toStrictEqual([0.05 + PATH_LIFT / 2, 2 + PATH_LIFT / 2].map(v => expect.closeTo(v, 12)));
    const short = 0.95 + PATH_LIFT * (2 - 3 / Math.SQRT2) - trail.point(1 + 0.05 * Math.SQRT2, newPathPoint()).z;
    const most = 2 * STEP * (1 / Math.cos(Math.PI / 8) - 1);
    expect(short).toBeGreaterThanOrEqual(0);
    expect(short).toBeLessThanOrEqual(most);
  });
});

describe("a trail over a box", () => {
  // a box 3 along z and 2 high, its near wall at z 0 and its far wall at z 3, on a floor at y 0
  const box = profile([{ z: -FAR, y: 0 }, { z: 0, y: 0 }, { z: 0, y: 2 }, { z: 3, y: 2 }, { z: 3, y: 0 }, { z: FAR, y: 0 }]);
  /** How far along the box's profile from z -3 on the floor a point of it is, worked from its faces. */
  const along = (p: PathPoint): number => {
    if (p.z < -1e-9) return p.z + 3;
    if (p.y < 2 - 1e-9 && p.z < 1.5) return 3 + p.y;
    if (p.y > 2 - 1e-9) return 5 + p.z;
    if (p.z < 3 + 1e-9) return 8 + (2 - p.y);
    return 10 + (p.z - 3);
  };
  const STRIDE = 0.05, hit = newSurfaceHit();
  const step = (trail: Trail): void => {
    const h = trail.head, f = trail.fwd;
    trail.advance({ x: h.x + f.x * STRIDE, y: h.y + f.y * STRIDE, z: h.z + f.z * STRIDE });
  };
  /** The path's every point and its head's forward, held to the surface: on it, and the forward along it. */
  const onSurface = (trail: Trail): void => {
    const h = trail.head;
    expect(Math.abs(box.nearest(h.x, h.y, h.z, 1, hit).gap)).toBeLessThan(1e-9);
    expect(trail.fwd.length()).toBeCloseTo(1, 12);
    expect(trail.fwd.x * h.nx + trail.fwd.y * h.ny + trail.fwd.z * h.nz).toBeCloseTo(0, 9);
  };

  test("climbs the wall, goes over the lip, crosses the top and comes down the far side, a stride along the surface each step", () => {
    const trail = new Trail({ x: 0, y: 0, z: -3 }, 0, box);
    // 12.5 of profile from z -3 to z 5.5 on the far floor, 250 strides. At each foot the ball, run into
    // the wall, touches it PATH_LIFT up when its centre reaches the corner's, PATH_LIFT out from both
    // faces, so the head gains 2 PATH_LIFT there; at each lip the ball rolls over the edge while the
    // head stays on it, a quarter turn of PATH_LIFT, so the head trails its strides most past both lips
    // and before the far foot, by (pi - 2) PATH_LIFT (test claim 0e5f68ff, decision 7e66c019)
    const seen: number[] = [];
    for (let k = 1; k <= 250; k++) {
      step(trail);
      onSurface(trail);
      const s = along(trail.head);
      expect(s).toBeLessThanOrEqual(k * STRIDE + 2 * PATH_LIFT + 1e-9);
      expect(s).toBeGreaterThanOrEqual(k * STRIDE - (Math.PI - 2) * PATH_LIFT - 4 * STRIDE);
      seen.push(s);
    }
    expect(seen.every((s, k) => k === 0 || s >= held(seen[k - 1], k - 1, seen.length))).toBe(true);
    expect(trail.head.z).toBeGreaterThan(3);
    expect(trail.head.y).toBe(0);
    expect(trail.heading).toBeCloseTo(0, 9);
    // every point of the path behind the head is on the surface, to within the corner chord (PATH_LIFT / 2 at 90 deg)
    for (let s = 0; s <= 12; s += 0.1) expect(Math.abs(box.nearest(...xyz(trail.point(s, newPathPoint())), 1, hit).gap)).toBeLessThan(PATH_LIFT / 2);
  });

  test("turned round on top, comes back down the wall it climbed and walks off on the floor the way it came", () => {
    const trail = new Trail({ x: 0, y: 0, z: -3 }, 0, box);
    // 6.5 of profile takes the head to z 1.5 on the top, less what the foot and the lip cost it
    for (let k = 0; k < 200 && along(trail.head) < 6.5; k++) step(trail);
    expect(along(trail.head)).toBeGreaterThanOrEqual(6.5);
    trail.turn(Math.PI);
    expect(trail.fwd.z).toBeCloseTo(-1, 9);
    for (let k = 0; k < 120; k++) { step(trail); onSurface(trail); }
    expect(trail.head.z).toBeLessThan(0);
    expect(trail.head.y).toBe(0);
    expect(Math.abs(trail.heading)).toBeCloseTo(Math.PI, 9);
  });

  test("on the wall, frames the body square to it: up out of it, forward up the wall, right across it", () => {
    const trail = new Trail({ x: 0, y: 0, z: -3 }, 0, box);
    for (let k = 0; k < 200 && along(trail.head) < 4.6; k++) step(trail);
    expect(along(trail.head)).toBeGreaterThanOrEqual(4.6);
    // 1.6 up the wall the head is 0.6 below the lip, so a segment 0.8 behind it rides the wall at
    // y 0.8 with the frame's whole span on the wall: up -z, forward +y, right up x forward, +x
    const pose = trail.pose(0.8, newPose()), worked = trail.head.y - 0.8;
    expect([pose.up.x, pose.up.y, pose.up.z]).toStrictEqual([0, 0, -1].map(v => expect.closeTo(v, 9)));
    expect([pose.fwd.x, pose.fwd.y, pose.fwd.z]).toStrictEqual([0, 1, 0].map(v => expect.closeTo(v, 9)));
    expect([pose.right.x, pose.right.y, pose.right.z]).toStrictEqual([1, 0, 0].map(v => expect.closeTo(v, 9)));
    expect([pose.x, pose.y, pose.z]).toStrictEqual([0, worked, -BODY_H].map(v => expect.closeTo(v, 9)));
    expect(new THREE.Vector3().crossVectors(pose.up, pose.fwd).distanceTo(pose.right)).toBeLessThan(1e-12);
  });

  test("refuses a heading no forward along the surface has: level, and facing along a wall's way out", () => {
    const wall = profile([{ z: 0, y: -FAR }, { z: 0, y: FAR }]);
    // the wall's way out is -z to the last place in x and z; its y is the float noise of the touch
    expect(() => new Trail({ x: 0, y: 0, z: -0.5 }, 0, wall)).toThrow(/^PATH_HEADING_ALONG_NORMAL: heading 0 faces along the surface's way out \(0, [-0-9.e]+, -1\)$/);
  });

  test("refuses to lay its joints on a path curled round tighter than a segment is long, naming the joint, and lays none past its line", () => {
    // a head driven round and round a circle of radius 0.1 on level ground: every point of the circle
    // lies within its diameter 0.2 of the head, short of the head's own 0.3 to the first segment, so
    // the first joint lies on the straight path left behind the circle, and each joint after it
    // further back along that. As the circle eats it, the straight path runs out under the last joint
    // first, 0.27 from the one before, while the trail still holds 13.8 of path
    const t = new Trail({ x: 0, y: 0.25, z: 0 }, 0, level), r = 0.1, round = (2 * Math.PI * r) / STEP;
    let a = 0, refused = "";
    for (let k = 0; k < 30 * round && refused === ""; k++) {
      a += (2 * Math.PI) / round;
      try { t.advance({ x: r - r * Math.cos(a), y: 0.25, z: r * Math.sin(a) }); } catch (e) { refused = String(e); }
    }
    expect(refused).toMatch(/^Error: TRAIL_JOINT_UNREACHED: joint 15 lies 0\.3375[0-9]* from joint 14, and no point of the path's 16\.7[0-9]+ behind the head lies that far from it$/);
  });

  test("retreat backs smoothly down a climbed wall onto the floor, bends with steering, and stops when tail is blocked", () => {
    const trail = new Trail({ x: 0, y: 0, z: -3 }, 0, box);
    expect(trail.retreat(0, 0, () => true)).toBe(0);
    // Climb up the wall first.
    for (let k = 0; k < 140; k++) step(trail);
    const climbedY = trail.head.y;
    expect(climbedY).toBeGreaterThan(1);
    // Back straight down off the wall onto the floor keeping head facing +z.
    for (let k = 0; k < 220; k++) {
      expect(trail.retreat(0.025, 0, () => true)).toBeGreaterThan(0);
      onSurface(trail);
    }
    expect(trail.head.y).toBe(0);
    expect(trail.head.z).toBeLessThan(-1);
    expect(trail.fwd.z).toBeGreaterThan(0.99);
    // A blocked tail exhausts any sub-step slack and then prevents backing up, returning 0.
    trail.retreat(0.05, 0, () => false);
    const zBeforeBlock = trail.head.z;
    expect(trail.retreat(0.025, 0, () => false)).toBe(0);
    expect(trail.head.z).toBeCloseTo(zBeforeBlock, 9);
    // Steered reverse curves the tail end smoothly over repeated steps.
    const trail2 = new Trail({ x: 0, y: 0, z: 0 }, 0, level);
    for (let k = 0; k < 600; k++) trail2.retreat(0.025, 0.004, () => true);
    expect(Math.abs(trail2.heading)).toBeGreaterThan(0.1);
  });
});

const xyz = (p: PathPoint): [number, number, number] => [p.x, p.y, p.z];
