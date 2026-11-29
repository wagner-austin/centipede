/**
 * The walk's invariant detectors, each seen to fire. The soak checks that a walk keeps every count at
 * nothing, which proves nothing unless each count can be made to rise: so a real game's centipede is
 * measured as it stands, and then with one thing at a time put wrong (a number not finite, a knee
 * driven into the soil or over the next plate, the belly sunk into the ground).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import type { Game } from "../../src/game.js";
import type { Leg } from "../../src/gait.js";
import { measure } from "../../src/measure.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { newStats, type BugStats } from "../../src/stats.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;

/** A game whose centipede has walked half a second, its legs posed by the skeleton. */
function walked(): Game {
  const g = makeGame();
  for (let k = 0; k < 30; k++) g.tick(DT);
  return g;
}

/** The legs as they stand, each with its own copies of the points a case may put wrong. */
const legsOf = (g: Game): Leg[] => g.bug.gait.legs.map(l => ({
  ...l, foot: l.foot.clone(), lift: l.lift.clone(), knee: l.knee.clone(), hip: l.hip.clone(), ankle: l.ankle.clone(),
}));

const counts = (s: BugStats): number[] => [s.nonFinite, s.kneeOverPlate, s.legInSurface, s.bellyClip, s.kneeInRock];

describe("measure", () => {
  test("a centipede standing as it walked counts one frame and nothing wrong", () => {
    const g = walked();
    const s = newStats();
    measure(s, g.bug.body, legsOf(g), null);
    expect(s.frames).toBe(1);
    expect(counts(s)).toStrictEqual([0, 0, 0, 0, 0]);
  });

  test("a foot that is not a number is counted not finite", () => {
    const g = walked();
    const legs = legsOf(g), s = newStats();
    held(legs[7], 7, legs.length).foot.x = Number.NaN;
    measure(s, g.bug.body, legs, null);
    expect(counts(s)).toStrictEqual([1, 0, 0, 0, 0]);
  });

  test("a knee under a rock's top is counted inside the rock, and one resting on the top is not", () => {
    const g = walked();
    const legs = legsOf(g), leg = held(legs[12], 12, legs.length);
    // a flat-topped rock 0.3 high centred under the knee, its envelope 0.3 in every bin, its top 0.1 over the knee
    const rock: Obstacle = { kind: "rock", x: leg.knee.x, z: leg.knee.z, y: leg.knee.y - 0.2, r: 0.25, env: new Float32Array(8).fill(0.3) };
    g.world.rocks.push(rock);
    const s = newStats();
    measure(s, g.bug.body, legs, null);
    expect(s.kneeInRock).toBe(1);
    // the envelope holds 0.3 as a 32-bit float, so the top is the rock's base plus that value exactly
    leg.knee.y = rock.y + held(rock.env[0], 0, rock.env.length);
    expect(rockTopAt(rock, leg.knee.x, leg.knee.z)).toBe(leg.knee.y);
    const resting = newStats();
    measure(resting, g.bug.body, legs, null);
    expect(resting.kneeInRock).toBe(0);
  });

  test("a raised leg is counted as a raised frame and kept out of the feet's ground clearance, and a planted one is not", () => {
    const g = walked();
    const legs = legsOf(g), standing = newStats();
    measure(standing, g.bug.body, legs, null);
    expect(standing.aerialFrames).toBe(0);
    // three legs raised, one of them pushed far into the ground, where a planted foot's clearance would read it
    for (const k of [0, 1, 2]) held(legs[k], k, legs.length).step = { kind: "aerial" };
    held(legs[0], 0, legs.length).foot.y -= 5;
    const raised = newStats();
    measure(raised, g.bug.body, legs, null);
    expect(raised.aerialFrames).toBe(3);
    const ground = g.world.ground;
    expect(raised.minFootGround).toBe(Math.min(...legs.slice(3).map(l => l.foot.y - ground.surface(l.foot.x, l.foot.z))));
  });

  test("a head off at infinity is counted not finite", () => {
    const g = walked();
    const s = newStats();
    g.bug.trail.head.x = Number.POSITIVE_INFINITY;
    measure(s, g.bug.body, legsOf(g), null);
    expect(s.nonFinite).toBe(1);
  });

  test("a knee driven half a unit into the soil puts that leg inside the surface", () => {
    const g = walked();
    const legs = legsOf(g), s = newStats();
    const leg = held(legs[10], 10, legs.length);
    leg.knee.y = g.world.ground.surface(leg.knee.x, leg.knee.z) - 0.5;
    measure(s, g.bug.body, legs, null);
    expect(counts(s)).toStrictEqual([0, 0, 1, 0, 0]);
  });

  test("a knee lying on the next segment's back plate is counted as crossing the body", () => {
    const g = walked();
    const legs = legsOf(g), s = newStats();
    const leg = held(legs[6], 6, legs.length), next = g.bug.body.seg(leg.i + 1);
    leg.knee.set(next.x, next.y + 0.3, next.z);
    measure(s, g.bug.body, legs, null);
    expect(s.kneeOverPlate).toBe(1);
  });

  test("a segment sunk a unit into the ground clips the belly by that unit less its clearance", () => {
    const g = walked();
    const s = newStats();
    held(g.bug.body.segMats[10], 10, g.bug.body.segMats.length).premultiply(new THREE.Matrix4().makeTranslation(0, -1, 0));
    measure(s, g.bug.body, legsOf(g), null);
    expect(s.bellyClip).toBe(1);
    // the belly rides above the ground, and never as high as the body is tall (0.4)
    expect(s.maxBellyDepth).toBeGreaterThan(0.6);
    expect(s.maxBellyDepth).toBeLessThanOrEqual(1);
  });
});
