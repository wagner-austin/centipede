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
import { newStats, type BugStats } from "../../src/stats.js";
import { at } from "../../src/util.js";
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

const counts = (s: BugStats): number[] => [s.nonFinite, s.kneeOverPlate, s.legInSurface, s.bellyClip];

describe("measure", () => {
  test("a centipede standing as it walked counts one frame and nothing wrong", () => {
    const g = walked();
    const s = newStats();
    measure(s, g.bug.body, legsOf(g), null);
    expect(s.frames).toBe(1);
    expect(counts(s)).toStrictEqual([0, 0, 0, 0]);
  });

  test("a foot that is not a number is counted not finite", () => {
    const g = walked();
    const legs = legsOf(g), s = newStats();
    at(legs, 7).foot.x = Number.NaN;
    measure(s, g.bug.body, legs, null);
    expect(counts(s)).toStrictEqual([1, 0, 0, 0]);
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
    const leg = at(legs, 10);
    leg.knee.y = g.world.ground.surface(leg.knee.x, leg.knee.z) - 0.5;
    measure(s, g.bug.body, legs, null);
    expect(counts(s)).toStrictEqual([0, 0, 1, 0]);
  });

  test("a knee lying on the next segment's back plate is counted as crossing the body", () => {
    const g = walked();
    const legs = legsOf(g), s = newStats();
    const leg = at(legs, 6), next = g.bug.body.seg(leg.i + 1);
    leg.knee.set(next.x, next.y + 0.3, next.z);
    measure(s, g.bug.body, legs, null);
    expect(s.kneeOverPlate).toBe(1);
  });

  test("a segment sunk a unit into the ground clips the belly by that unit less its clearance", () => {
    const g = walked();
    const s = newStats();
    at(g.bug.body.segMats, 10).premultiply(new THREE.Matrix4().makeTranslation(0, -1, 0));
    measure(s, g.bug.body, legsOf(g), null);
    expect(s.bellyClip).toBe(1);
    // the belly rides above the ground, and never as high as the body is tall (0.4)
    expect(s.maxBellyDepth).toBeGreaterThan(0.6);
    expect(s.maxBellyDepth).toBeLessThanOrEqual(1);
  });
});
