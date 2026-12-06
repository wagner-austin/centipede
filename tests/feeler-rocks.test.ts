/**
 * One owner selects reachable rock targets for each antenna (board task 8323859c; upheld claims
 * 4efda8bf and 95287ed6). Real bodies and sensing replace the old aim-stage 1.8-unit attraction.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { AntennalSensing } from "../src/antenna-sensing.js";
import { Body } from "../src/body.js";
import { BUG_SCALE } from "../src/dimensions.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../src/feeler-motion.js";
import { Ground } from "../src/ground.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { newPose } from "../src/trail.js";
import { TreeLayout } from "../src/tree-layout.js";
import { held } from "../src/util.js";

const rock = (x: number, z: number): Obstacle => ({ kind: "rock", x, z, y: 0, r: 0.2, env: new Float32Array(8).fill(3) });

/** One physical head frame, aimed and then given the actual sensing owner's goals. */
function sensed(rocks: readonly Obstacle[]): { targets: number[][]; distances: readonly number[] } {
  const feelers = new Feelers(FEELER_RATE, ANTENNA_REACH), head = newPose(), q = new THREE.Quaternion();
  head.y = 2;
  const body = new Body(new Ground(new TreeLayout([])), rocks, ORIGIN_START);
  const frame = { head, headQuat: q, tailQuat: q, v: 1 };
  const sense = new AntennalSensing();
  feelers.aim(1 / 60, frame);
  sense.prepare(1 / 60, frame, body, feelers, new THREE.Matrix4().makeTranslation(0, 2, 0));
  return { targets: feelers.antennae.map(c => c.targets.flatMap(t => t.toArray())), distances: [...sense.probeDistances] };
}

test("each antenna selects its own reachable side without the other rock changing its oscillator targets", () => {
  // Claim d1958269: sockets (+/-0.07,2.06,0.2), radius 0.2, and rock top 2.4 give
  // same-side offsets (0.43,1) at socket height. Twelve decimals allow floating reconstruction
  // of that circle point, not a different origin. Each rock is outside the opposite overlap.
  const left = rock(-0.5, 1.2), right = rock(0.5, 1.2), both = sensed([left, right]);
  const distance = Math.hypot(0.5 - 0.07 * BUG_SCALE, 1.2 - 0.2 * BUG_SCALE) - 0.2;
  for (const d of both.distances) expect(d).toBeCloseTo(distance, 12);
  const leftOnly = sensed([left]), rightOnly = sensed([right]);
  expect(leftOnly.distances[0]).toBeCloseTo(distance, 12);
  expect(leftOnly.distances[1]).toBe(0);
  expect(rightOnly.distances[0]).toBe(0);
  expect(rightOnly.distances[1]).toBeCloseTo(distance, 12);
  const leftTargets = leftOnly.targets;
  expect(held(both.targets[0], 0, both.targets.length)).toEqual(held(leftTargets[0], 0, leftTargets.length));
  const rightTargets = rightOnly.targets;
  expect(held(both.targets[1], 1, both.targets.length)).toEqual(held(rightTargets[1], 1, rightTargets.length));
  expect(sensed([right, left]).targets).toEqual(both.targets);
});

test("equally near rocks eligible for both sides choose the first listed, with a visible target difference", () => {
  // Claim 54c1e6a4: symmetry about the head is not a tie about either socket. Preserve this pair
  // as a nearest-per-side property, independent of list order and with visibly different goals.
  const left = rock(-0.1, 1.4), right = rock(0.1, 1.4);
  const l = sensed([left]), r = sensed([right]), both = sensed([left, right]);
  expect(l.distances[0]).toBeLessThan(held(r.distances[0], 0, r.distances.length));
  expect(r.distances[1]).toBeLessThan(held(l.distances[1], 1, l.distances.length));
  expect(both.targets).toEqual([l.targets[0], r.targets[1]]);
  expect(sensed([right, left]).targets).toEqual(both.targets);
  expect(l.targets).not.toEqual(r.targets);
  for (const side of [0, 1]) {
    const socketX = (2 * side - 1) * 0.07 * BUG_SCALE;
    const socketZ = 0.2 * BUG_SCALE;
    // Binary-exact +/-1/8 offsets remain equal after subtracting this socket. Both are inside
    // its 0.25 overlap, ahead by 1.4 - socketZ, at socket height, with equal radii and reachable targets.
    const a = rock(socketX - 0.125, 1.4), b = rock(socketX + 0.125, 1.4);
    expect(a.x - socketX).toBe(-0.125);
    expect(b.x - socketX).toBe(0.125);
    const first = sensed([a]), second = sensed([b]);
    const distance = Math.hypot(0.125, 1.4 - socketZ) - 0.2;
    expect(first.distances[side]).toBeCloseTo(distance, 12);
    expect(second.distances[side]).toBe(first.distances[side]);
    expect(sensed([a, b]).targets[side]).toEqual(first.targets[side]);
    expect(sensed([b, a]).targets[side]).toEqual(second.targets[side]);
    expect(first.targets[side]).not.toEqual(second.targets[side]);
  }
});

test("targets beyond 1.8 are reachable, but an obstacle behind the head or beyond the antenna is not", () => {
  const forward = sensed([rock(0, 2.4)]);
  // Claim 0da12659: from either socket the centre is (0.07,2.2) away in plan. The top is
  // above the socket, so no vertical leg enters this distance; tolerate only float rounding.
  const distance = Math.hypot(0.07 * BUG_SCALE, 2.4 - 0.2 * BUG_SCALE) - 0.2;
  expect(forward.distances[0]).toBeCloseTo(distance, 12);
  expect(forward.distances[1]).toBeCloseTo(distance, 12);
  for (const d of forward.distances) expect(d).toBeGreaterThan(1.8);
  // 40 articles at 0.13 * 0.985^k total under 5.2; a 9.8-unit edge cannot be reached.
  expect(sensed([rock(0, 10)]).distances).toEqual([0, 0]);
  expect(sensed([rock(0, -1)]).distances).toEqual([0, 0]);
});
