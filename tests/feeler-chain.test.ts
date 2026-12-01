/** Physical state, contact recovery and target ownership survive the chain representation change. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Chain, FEELER_STEP, reachTarget, type Tuning } from "../src/feeler-motion.js";
import { moveChain } from "../src/feeler-physics.js";
import { newPose } from "../src/trail.js";
import { held } from "../src/util.js";

const TUNING: Tuning = { rates: [], offsets: [], omegaBase: 60, omegaTip: 35, damping: 0.18, gravity: 0, air: 3, friction: 0, carry: 0 };
const LENGTH = 0.1;

function straight(n: number): Chain {
  const c = new Chain(n, TUNING, []);
  for (const t of c.targets) t.set(0, 0, 1);
  c.settle();
  return c;
}

function step(c: Chain): void {
  moveChain(c, new THREE.Vector3(), new THREE.Quaternion(), FEELER_STEP, () => LENGTH,
    () => 0, () => -Infinity, () => -Infinity, [], () => false, () => false);
}

test("final tube projection determines both velocities and the direction that is drawn", () => {
  const c = straight(2);
  moveChain(c, new THREE.Vector3(), new THREE.Quaternion(), FEELER_STEP, () => LENGTH,
    () => 0, () => -Infinity, () => -Infinity, [], (_base, dir, k) => {
      if (k === 0) return false;
      dir.set(0, 1, 0); return true;
    }, () => false);
  // Only the final full-tube projection moved article one: z -> y, about -x by pi/2.
  expect(held(c.dirs[1], 1, 2).toArray()).toStrictEqual([0, 1, 0]);
  expect(held(c.vels[1], 1, 2).distanceTo(new THREE.Vector3(0, LENGTH / FEELER_STEP, -LENGTH / FEELER_STEP))).toBeLessThan(1e-12);
  expect(held(c.angVels[1], 1, 2).distanceTo(new THREE.Vector3(-Math.PI / (2 * FEELER_STEP), 0, 0))).toBeLessThan(1e-12);
  expect(c.touching).toStrictEqual([false, true]);
  expect(held(c.vels[0], 0, 2).toArray()).toStrictEqual([0, 0, 0]);
});

test("acquisition, switch and loss use the same curve owner without resetting physical state", () => {
  const active = straight(6), control = straight(6);
  const frame = { head: newPose(), headQuat: new THREE.Quaternion(), tailQuat: new THREE.Quaternion(), v: 0, rear: 0 };
  let response = 0;
  for (let tick = 0; tick < 90; tick++) {
    // Goal acquired at 10, switched at 35, lost at 60. Fitting changes targets alone;
    // copying them to a control must reproduce direction and both velocities exactly.
    const turn = tick < 10 || tick >= 60 ? 0 : tick < 35 ? 0.08 : -0.06;
    active.targets.forEach(dir => dir.set(0, 0, 1));
    if (tick >= 10 && tick < 60) {
      const goal = new THREE.Vector3(0, 0, LENGTH);
      for (let k = 1; k < 6; k++) goal.addScaledVector(new THREE.Vector3(Math.sin(turn * k), 0, Math.cos(turn * k)), LENGTH);
      reachTarget(active, new THREE.Vector3(), goal, () => LENGTH, frame);
    }
    control.targets.forEach((dir, k) => dir.copy(held(active.targets[k], k, 6)));
    step(active); step(control);
    for (let k = 0; k < 6; k++) {
      expect(held(active.dirs[k], k, 6).toArray()).toStrictEqual(held(control.dirs[k], k, 6).toArray());
      expect(held(active.vels[k], k, 6).toArray()).toStrictEqual(held(control.vels[k], k, 6).toArray());
      expect(held(active.angVels[k], k, 6).toArray()).toStrictEqual(held(control.angVels[k], k, 6).toArray());
      expect(held(active.dirs[k], k, 6).length()).toBeCloseTo(1, 13);
      response = Math.max(response, Math.abs(held(active.dirs[k], k, 6).x));
    }
    if (tick === 10) expect(held(active.dirs[5], 5, 6).distanceTo(held(active.targets[5], 5, 6))).toBeGreaterThan(0.001);
  }
  expect(response).toBeGreaterThan(0.001);
});

test("settling resets angular motion as well as endpoints and retains equilibrium", () => {
  const c = straight(4);
  c.targets.forEach((d, k) => d.set(Math.sin(0.2 * k), 0, Math.cos(0.2 * k)));
  for (let tick = 0; tick < 10; tick++) step(c);
  expect(Math.max(...c.angVels.map(v => v.length()))).toBeGreaterThan(0.001);
  c.settle();
  expect(c.angVels.map(v => v.toArray())).toStrictEqual(Array.from({ length: 4 }, () => [0, 0, 0]));
  c.dirs.forEach((d, k) => expect(d.toArray()).toStrictEqual(held(c.targets[k], k, 4).toArray()));
  for (let tick = 0; tick < 10; tick++) step(c);
  c.dirs.forEach((d, k) => expect(d.distanceTo(held(c.targets[k], k, 4))).toBeLessThan(1e-12));
});

test("post-contact angular velocity preserves both defined near-antipodal axes", () => {
  for (const sign of [-1, 1]) for (const epsilon of [5e-7, 1e-13]) for (const angle of [0, 0.37, 2.1]) {
    const c = straight(2);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
    // +Z to almost -Z through signed X: the unique shortest rotation is about signed Y.
    const final = new THREE.Vector3(sign * Math.sin(epsilon), 0, -Math.cos(epsilon)).applyQuaternion(rotation);
    moveChain(c, new THREE.Vector3(), new THREE.Quaternion(), FEELER_STEP, () => LENGTH,
      () => 0, () => -Infinity, () => -Infinity, [], (_base, dir, k) => {
        if (k === 0) return false;
        dir.copy(final); return true;
      }, () => false);
    const expected = new THREE.Vector3(0, sign * (Math.PI - epsilon) / FEELER_STEP, 0).applyQuaternion(rotation);
    expect(held(c.angVels[1], 1, 2).distanceTo(expected)).toBeLessThan(1e-12);
    expect(held(c.dirs[1], 1, 2).toArray()).toStrictEqual(final.toArray());
    expect(c.touching).toStrictEqual([false, true]);
  }
});

test("both approaches to a half-turn drive finite restoring motion along their defined axes", () => {
  for (const sign of [-1, 1]) for (const epsilon of [5e-7, 1e-13]) for (const angle of [0, 0.37, 2.1]) {
    const c = straight(2);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
    held(c.dirs[1], 1, 2).set(sign * Math.sin(epsilon), 0, -Math.cos(epsilon)).applyQuaternion(rotation);
    step(c);
    const angular = held(c.angVels[1], 1, 2);
    // sin(theta) = sin(epsilon), with backward Euler's scalar angular denominator.
    const expected = FEELER_STEP * 35 ** 2 * (2 - Math.sin(epsilon)) /
      (1 + FEELER_STEP * 2 * TUNING.damping * 35 + FEELER_STEP ** 2 * 35 ** 2);
    expect(angular.distanceTo(new THREE.Vector3(0, -sign * expected, 0).applyQuaternion(rotation))).toBeLessThan(1e-12);
    expect(angular.length()).toBeGreaterThan(1);
    expect(held(c.dirs[1], 1, 2).length()).toBeCloseTo(1, 14);
  }
  const cut = straight(2);
  held(cut.dirs[1], 1, 2).set(0, 0, -1);
  step(cut);
  expect(held(cut.angVels[1], 1, 2).length()).toBeGreaterThan(1);
  expect(held(cut.dirs[1], 1, 2).length()).toBeCloseTo(1, 14);
});
