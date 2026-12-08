/**
 * Steering exactly on each of its thresholds. Every case puts its input on the line itself, with a
 * value worked out so that it lands there in double precision, and says from the rule which side the
 * line belongs to; a companion case just past it shows the other side. A chance is taken when a draw
 * in [0, 1) falls under it, so a draw equal to the chance does not take it. The autopilot's draws are
 * handed in, so each case names exactly the draws it uses and a draw past them fails the case.
 */
import * as THREE from "three";
import { beforeEach, describe, expect, test } from "vitest";
import type { TreeLayout } from "../src/tree-layout.js";
import type { Obstacle } from "../src/rocks.js";
import { AUTO_DASH, CLEARANCE, Pace, Steering, slide } from "../src/steering.js";
import { SurfaceKind } from "../src/surface.js";
import { held, makeNoise3, type Uniform } from "../src/util.js";
import { headingDrive } from "./drive-fixtures.js";
import { openTrees } from "./tree-fixtures.js";

// open floor, the real ground with no trees and so no walls, made afresh for each case
// (tests/tree-fixtures.ts says why)
let OPEN: TreeLayout;
beforeEach(() => { OPEN = openTrees(); });
const rock = (x: number, z: number, r: number): Obstacle => ({ kind: "rock", x, z, y: 0, r, env: new Float32Array(8) });

/** A generator handing out exactly these draws in order; one more is refused by held(). */
function draws(...values: number[]): Uniform {
  let k = 0;
  return (): number => {
    const index = k++;
    return held(values[index], index, values.length);
  };
}

const noise = makeNoise3(3);
/** The autopilot's two-octave wander of the clock, the turn it takes with nothing near. */
const wander = (t: number): number => 1.1 * noise(t * 0.23, 0.5, 4.2) + 0.5 * noise(t * 0.8, 9.1, 1.3);

describe("slide", () => {
  test.each([2 * Math.PI + 0.3, -7, 40, 1000.25])("keeps a heading of %f that runs exactly along the wall as it was given", h => {
    // the normal (cos h, -sin h) is square to the heading (sin h, cos h): the dot is sin h cos h less
    // cos h sin h, the same two products, so exactly 0. Not heading into the wall, it is left alone,
    // not turned to the tangent's own angle, which would bring it back into (-pi, pi]
    expect(slide(h, Math.cos(h), -Math.sin(h))).toBe(h);
  });
});

describe("the autopilot's pace", () => {
  test("ends its first walk when its six seconds are spent exactly, and not a moment before", () => {
    const spent = new Steering([], OPEN, draws(0.2, 0.5));
    spent.updateBehaviour(6, 1);
    expect(spent.state).toBe(Pace.Pause);
    // no draw is taken while the walk lasts
    const walking = new Steering([], OPEN, draws());
    walking.updateBehaviour(5.75, 1);
    expect(walking.state).toBe(Pace.Walk);
  });

  test("pauses on a draw under 0.7 and dashes on a draw of 0.7 itself", () => {
    const dash = new Steering([], OPEN, draws(0.7, 0.5));
    dash.updateBehaviour(6, 1);
    expect(dash.state).toBe(Pace.Dash);
    const pause = new Steering([], OPEN, draws(0.6999, 0.5));
    pause.updateBehaviour(6, 1);
    expect(pause.state).toBe(Pace.Pause);
  });
});

describe("the player's turn", () => {
  const driven = (heading: number): Steering => {
    const st = new Steering([], OPEN, draws());
    st.auto = false; st.v = 100; st.drive = headingDrive(heading, 1);
    return st;
  };

  test("asked to turn exactly 2.7 off, turns the short way; past 2.7 it commits to its last side", () => {
    // angleDiff(-2.7, 0) is -2.7 exactly. Only "more than 2.7" counts as turning right round
    expect(driven(-2.7).turnRate(0, 0, 0, 0, [])).toBeCloseTo(3.4 * -2.7, 12);
    // a fresh player's last side is +1, so 2.75 to the left is taken round to the right
    expect(driven(-2.75).turnRate(0, 0, 0, 0, [])).toBeCloseTo(3.4 * 2.75, 12);
  });

  test("heeds a rock 0.15 behind square exactly, and passes over one further behind", () => {
    // heading +z from the origin, the rock's direction (dx, dz) has dz / |d| = -0.15 exactly (found
    // by search); the head is well inside its ring, so the urgency is all of 0.35 + 0.65 * -0.15, and
    // the rock lies to the right (+x), so the player is steered left, at a weight of 0.3
    const st = new Steering([rock(0.0009886859966642596, -0.00015, 0.3)], OPEN, draws());
    st.auto = false; st.v = 100; st.drive = headingDrive(0, 1);
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(-(0.35 + 0.65 * -0.15) * 4 * 0.3, 12);
    const behind = new Steering([rock(0.0009886859966642596, -0.0002, 0.3)], OPEN, draws());
    behind.auto = false; behind.v = 100; behind.drive = headingDrive(0, 1);
    expect(behind.turnRate(0, 0, 0, 0, [])).toBe(0);
  });
});

describe("the wedge check", () => {
  /** An autopilot that has dashed for dt seconds at the dash's own speed, so it expected 4.5 dt. */
  const dashed = (dt: number, rng: Uniform): Steering => {
    const st = new Steering([], OPEN, rng);
    st.dash = true; st.v = AUTO_DASH;
    st.updateBehaviour(dt, 1);
    return st;
  };

  test("does not turn round when it expected to cover exactly 1, only more", () => {
    // 4.5 * (2 / 9) is 1 exactly; standing still, it moved less than a quarter of that either way
    const one = dashed(2 / 9, draws());
    one.turnRate(0, 0, 0, 2, []);
    expect(one.escapes).toBe(0);
    const more = dashed(0.25, draws(0.5));
    more.turnRate(0, 0, 0, 2, []);
    expect(more.escapes).toBe(1);
  });

  test("does not turn round when it moved exactly a quarter of the way, only less", () => {
    // 4.5 * 0.25 = 1.125 expected, a quarter of it 0.28125, every figure exact in binary
    const quarter = dashed(0.25, draws());
    quarter.turnRate(0.28125, 0, 0, 2, []);
    expect(quarter.escapes).toBe(0);
    const less = dashed(0.25, draws(0.5));
    less.turnRate(0.28, 0, 0, 2, []);
    expect(less.escapes).toBe(1);
  });

  test("turns round for 1.6 seconds and is done at 1.6 exactly", () => {
    const st = dashed(0.25, draws(0.5));
    st.turnRate(0, 0, 0, 2, []);
    expect(st.escapes).toBe(1);
    // a draw of 0.5 turns it right round, so while it lasts the turn is held at its cap of 3
    expect(Math.abs(st.turnRate(0, 0, 0, 3.5, []))).toBe(3);
    // over, it wanders again, with nothing near
    expect(st.turnRate(0, 0, 0, 2 + 1.6, [])).toBeCloseTo(wander(2 + 1.6), 12);
  });
});

describe("following a rock", () => {
  const R = 0.5;
  /** The head south of a rock of radius R at the origin, this far from its centre, facing it. */
  const facing = (st: Steering, dist: number, t: number): number => st.turnRate(0, -dist, 0, t, []);

  test("takes up a rock within half a unit of its ring, and not one exactly half a unit out", () => {
    const reach = R + CLEARANCE + 0.5;
    const out = new Steering([rock(0, 0, R)], OPEN, draws());
    facing(out, reach, 0.5);
    expect(out.hugging).toBe(0);
    const inside = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5));
    facing(inside, reach - 0.01, 0.5);
    expect(inside.hugging).toBe(1);
  });

  test("follows on a draw under 0.45 and not on a draw of 0.45 itself", () => {
    const no = new Steering([rock(0, 0, R)], OPEN, draws(0.45));
    facing(no, R + CLEARANCE + 0.3, 0.5);
    expect(no.hugging).toBe(0);
    const yes = new Steering([rock(0, 0, R)], OPEN, draws(0.4499, 0.5));
    facing(yes, R + CLEARANCE + 0.3, 0.5);
    expect(yes.hugging).toBe(1);
  });

  test("on bark lets go of the rock it followed, and wanders as with nothing near", () => {
    // following from 0.5 for 4 seconds, then on a trunk's face at 0.75: no rock is near on bark, so
    // it hugs nothing and turns by its wander alone, held to the limit and no ring
    const st = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5)), near = R + CLEARANCE + 0.3;
    facing(st, near, 0.5);
    expect(st.hugging).toBe(1);
    st.bark = { head: { x: 0, y: 0.3, z: -near, nx: 0, ny: 0, nz: -1, kind: SurfaceKind.Bark }, fwd: new THREE.Vector3(0, 1, 0), overHead: (out): THREE.Vector3 => out.set(0, 0.3, -near) };
    const turn = facing(st, near, 0.75), limit = st.v / 0.75 + 0.15;
    expect(st.hugging).toBe(0);
    expect(turn).toBe(Math.max(-limit, Math.min(limit, wander(0.75))));
  });

  test("is still following at the very moment its time is up, and lets go after", () => {
    // a draw of 0.5 makes it follow for 2 + 0.5 * 4 = 4 seconds from 0.5, to 4.5 exactly; the rock
    // it let go of is not taken up again at once
    const st = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5));
    const near = R + CLEARANCE + 0.3;
    facing(st, near, 0.5);
    facing(st, near, 4.5);
    expect(st.hugging).toBe(1);
    facing(st, near, 4.75);
    expect(st.hugging).toBe(0);
  });

  test("keeps following having drifted exactly 1.2 out from the ring, and lets go further out", () => {
    // each frame judges how far out the head was the frame before
    const drift = R + CLEARANCE + 1.2;
    const kept = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5));
    facing(kept, R + CLEARANCE + 0.3, 0.5);
    facing(kept, drift, 1);
    facing(kept, drift, 1.5);
    expect(kept.hugging).toBe(1);
    const lost = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5));
    facing(lost, R + CLEARANCE + 0.3, 0.5);
    facing(lost, drift + 0.01, 1);
    facing(lost, drift + 0.01, 1.5);
    expect(lost.hugging).toBe(0);
  });

  test("met head-on, goes round to its right with the rock on its left, turning left to circle it", () => {
    // facing +z straight at the rock, the way from rock to head is (0, -1) and the tangent either
    // (1, 0) or (-1, 0): it takes (1, 0), to its right. 0.48 out from the ring of 0.5 + 0.66, the
    // head is 1.64 from the rock, and even the tightest right turn, a circle of 0.75 * 1.25 (the legs
    // push up to 1.25 times the speed asked) centred 0.9375 to its right, comes within
    // hypot(0.9375, 1.64) - 0.9375 = 0.95 of the rock, 0.21 inside the ring: so it turns right at
    // the whole limit, 3 / 0.75 + 0.15 (board task 27d49884, claim 6d88f796)
    const st = new Steering([rock(0, 0, R)], OPEN, draws(0.2, 0.5));
    st.v = 3;
    const d = R + CLEARANCE + 0.48;
    expect(facing(st, d, 0.5)).toBeCloseTo(3 / 0.75 + 0.15, 12);
    expect(st.hugging).toBe(1);
  });
});
