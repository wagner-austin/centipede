/**
 * Where a swinging foot heads, on a real game's still centipede in Chromium (board task a77014ca). The
 * full search for a landing spot judges each spot through the whole stance it would carry, so it runs on
 * a swing's first step, which picks the spot the arc aims at, and at touchdown, which decides where the
 * foot comes down; in between the foot keeps heading for the spot its first step chose. A swing whose
 * aimed spot is gone when it ends swings again, counted, and one whose first step found no foothold
 * searches again on the next.
 *
 * Each expected spot is worked from the trail as gait.ts states a landing spot: the neutral spot at arc
 * segS(i) - S * remaining - S * D * (0.5 + REACH_BIAS), moved LANDING_SHIFTS strides along the body,
 * stood 0.004 above the ground. Every spot used here lies at 0.65 of its leg's reach, inside the 0.96 a
 * landing is drawn in to, so none is drawn in, which each case asserts.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BUG_SCALE, segS } from "../../src/dimensions.js";
import { duty, stride, type Gait, type Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import { hipOn } from "../../src/leg-pose.js";
import type { Obstacle } from "../../src/rocks.js";
import { newStats, type BugStats } from "../../src/stats.js";
import { newPose, poseMatrix } from "../../src/trail.js";
import { boulderBeside } from "./boulders.js";
import { legAt, makeGame } from "./page.js";

const DT = 1 / 60;
// the rules gait.ts states: a swing takes at least 0.22 s, a step lands 0.5 + 0.14 of the stance's
// travel ahead of the neutral spot and within 0.96 of its reach, and the first shift a search tries
// after the leg's own spot is a quarter stride toward the head; a foot finding no foothold at the end
// of its swing swings again over half a swing
const MIN_SWING_TIME = 0.22, REACH_BIAS = 0.14, LAND = 0.96, FIRST_SHIFT = -0.25, RESWING = 0.5;
/** The swing's path along the way to its foothold, as gait.ts states it. */
const swingAlong = (t: number): number => 1 - Math.pow(1 - t, 2.2) + 0.08 * Math.sin(Math.PI * t) * t;

/** A new centipede, posed once and standing still, with the stride and duty of standing, and leg 8 on the right. */
function still(): { g: Game; gait: Gait; leg: Leg; S: number; D: number; adv: number } {
  const g = makeGame();
  g.bug.update(1e-6);
  const D = duty(0);
  // a still body's swing advances at the fastest a swing may take
  return { g, gait: g.bug.gait, leg: legAt(g, 8, 1), S: stride(0), D, adv: (DT * (1 - D)) / MIN_SWING_TIME };
}

/** One frame of the gait with the body still, and what it counted. */
function stepStill(gait: Gait, S: number, D: number): BugStats {
  const stats = newStats();
  gait.update(DT, 0, 0, 0, S, D, stats);
  return stats;
}

/** The spot `shift` strides along the body for a foot coming down `remaining` cycles from now, stood on the ground. */
function spot(g: Game, leg: Leg, remaining: number, shift: number, S: number, D: number): THREE.Vector3 {
  const s = segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS) + shift * S;
  const p = g.bug.gait.neutralFoot(leg.i, leg.side, s, new THREE.Vector3());
  expect(g.bug.gait.reach(leg, p)).toBeLessThan(LAND);
  p.y = g.world.ground.surface(p.x, p.z) + 0.004;
  return p;
}

/**
 * A stem two tall and 0.2 across in radius, halfway from where the leg's hip will be at touchdown,
 * `remaining` cycles from now, to the leg's own spot then, so the leg standing there would cross it:
 * round a thinner one (0.07 to 0.15) the leg turns its knee about hip-to-ankle and stands (claims
 * e67719fb and cd4a3585).
 */
function stemAcross(g: Game, leg: Leg, remaining: number, S: number, D: number): Obstacle {
  const pose = g.bug.body.trail.pose(segS(leg.i) - S * remaining, newPose());
  const hip = hipOn(poseMatrix(pose, new THREE.Matrix4(), new THREE.Quaternion()), leg.i, leg.side, new THREE.Vector3());
  const m = hip.lerp(spot(g, leg, remaining, 0, S, D), 0.5);
  const stem: Obstacle = { kind: "rock", x: m.x, z: m.z, y: g.world.ground.surface(m.x, m.z), r: 0.2 * BUG_SCALE, env: new Float32Array(8).fill(2 * BUG_SCALE) };
  g.world.rocks.push(stem);
  g.bug.body.findNearRocks();
  return stem;
}

/** Whether the full search now picks the spot a quarter stride toward the head, `remaining` cycles from now. */
function searchPicksShifted(g: Game, leg: Leg, remaining: number, S: number, D: number): void {
  const got = new THREE.Vector3(), shifted = spot(g, leg, remaining, FIRST_SHIFT, S, D);
  expect(g.bug.gait.landingSpot(leg, remaining, S, D, got)).toBe(true);
  expect(got.x).toBeCloseTo(shifted.x, 9);
  expect(got.z).toBeCloseTo(shifted.z, 9);
}

describe("a swinging foot", () => {
  test("keeps heading for the spot its first step chose after that spot stops being a foothold", () => {
    const { g, gait, leg, S, D, adv } = still();
    const start = leg.p, end = start + 0.34, lift = leg.foot.clone();
    leg.lift.copy(lift);
    leg.step = { kind: "swinging", start, end };
    stepStill(gait, S, D);
    const p = start + adv + adv, remaining = end - p;
    const own = spot(g, leg, remaining, 0, S, D);
    // a stem the leg would cross standing on its own spot: the search now sets it down a quarter stride on
    stemAcross(g, leg, remaining, S, D);
    searchPicksShifted(g, leg, remaining, S, D);
    stepStill(gait, S, D);
    expect(leg.p).toBe(p);
    expect(leg.step.kind).toBe("swinging");
    const want = lift.clone().lerp(own, swingAlong((p - start) / (end - start)));
    expect(leg.foot.x).toBeCloseTo(want.x, 9);
    expect(leg.foot.z).toBeCloseTo(want.z, 9);
  });

  test("comes down where the full search puts it at touchdown, not where its first step aimed", () => {
    const { g, gait, leg, S, D, adv } = still();
    const start = leg.p - 0.2, end = leg.p + adv + adv;
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start, end };
    stepStill(gait, S, D);
    expect(leg.step.kind).toBe("swinging");
    stemAcross(g, leg, 0, S, D);
    searchPicksShifted(g, leg, 0, S, D);
    stepStill(gait, S, D);
    expect(leg.p).toBe(end);
    expect(leg.step).toStrictEqual({ kind: "planted", cycle: Math.floor(end) });
    const want = spot(g, leg, 0, FIRST_SHIFT, S, D);
    expect(leg.foot.x).toBeCloseTo(want.x, 9);
    expect(leg.foot.z).toBeCloseTo(want.z, 9);
    expect(leg.foot.y).toBe(want.y);
  });

  test("whose aimed spot is gone when its swing ends exactly swings again from where the foot is, counted", () => {
    const { g, gait, leg, S, D, adv } = still();
    const start = leg.p - 0.2, end = leg.p + adv + adv, open = spot(g, leg, 0, 0, S, D);
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start, end };
    expect(stepStill(gait, S, D).missedFootholds).toBe(0);
    expect(leg.step.kind).toBe("swinging");
    const foot = leg.foot.clone();
    // the step aimed at a foothold; now a boulder so wide none is left along the body
    boulderBeside(g, leg, open, 0, 6 * BUG_SCALE, 1.2 * BUG_SCALE);
    expect(gait.landingSpot(leg, 0, S, D, new THREE.Vector3())).toBe(false);
    const stats = stepStill(gait, S, D);
    expect(leg.p).toBe(end);
    expect(stats.missedFootholds).toBe(1);
    expect(leg.step).toStrictEqual({ kind: "swinging", start: end, end: end + RESWING * (1 - D) });
    expect(leg.lift.toArray()).toStrictEqual(foot.toArray());
  });

  test("whose first step found no foothold heads for one as soon as one is there", () => {
    const { g, gait, leg, S, D, adv } = still();
    const start = leg.p, end = start + 0.34, lift = leg.foot.clone(), open = spot(g, leg, 0.34 - adv, 0, S, D);
    leg.lift.copy(lift);
    // a boulder so wide no spot along the body is a foothold; the search still writes a spot to head
    // for, within the landing reach, over whatever the vector held
    const rock = boulderBeside(g, leg, open, 0, 6 * BUG_SCALE, 1.2 * BUG_SCALE), none = new THREE.Vector3(99, 99, 99);
    expect(gait.landingSpot(leg, end - (start + adv), S, D, none)).toBe(false);
    expect(gait.reach(leg, none)).toBeLessThanOrEqual(LAND + 1e-9);
    leg.step = { kind: "swinging", start, end };
    stepStill(gait, S, D);
    g.world.rocks.splice(g.world.rocks.indexOf(rock), 1);
    g.bug.body.findNearRocks();
    stepStill(gait, S, D);
    const p = start + adv + adv;
    expect(leg.p).toBe(p);
    const want = lift.clone().lerp(spot(g, leg, end - p, 0, S, D), swingAlong((p - start) / (end - start)));
    expect(leg.foot.x).toBeCloseTo(want.x, 9);
    expect(leg.foot.z).toBeCloseTo(want.z, 9);
  });
});
