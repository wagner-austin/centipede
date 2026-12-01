/** Sensory goals must be reachable from the held root and bend smoothly across the whole chain. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { AntennalSensing } from "../src/antenna-sensing.js";
import { Body } from "../src/body.js";
import { ANTENNA_REACH, ANTENNA_TUNING, Chain, FEELER_STEP, Feelers, reachTarget, type FeelerFrame } from "../src/feeler-motion.js";
import { antennaLength, antennaSockets } from "../src/feelers.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { newPose } from "../src/trail.js";
import { TreeLayout } from "../src/tree-layout.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** A level head high enough that the probe geometry is independent of the ground below it. */
function headFrame(): FeelerFrame {
  const head = newPose();
  head.y = 10;
  return { head, headQuat: new THREE.Quaternion(), tailQuat: new THREE.Quaternion(), v: 0, rear: 0 };
}

test("a sensory target curve reaches its point smoothly with the first article, lengths and physical state retained", () => {
  const random = seededRandom(832);
  for (let sample = 0; sample < 25; sample++) {
    const feelers = new Feelers(0, ANTENNA_REACH), frame = headFrame();
    const rotation = sample === 0 ? new THREE.Quaternion() : new THREE.Quaternion().setFromEuler(
      new THREE.Euler((random() - 0.5) * Math.PI, random() * 2 * Math.PI, (random() - 0.5) * Math.PI));
    frame.head.fwd.applyQuaternion(rotation); frame.head.right.applyQuaternion(rotation); frame.head.up.applyQuaternion(rotation);
    frame.headQuat.copy(rotation);
    const origin = new THREE.Vector3(random() * 100 - 50, random() * 10, random() * 100 - 50);
    const root = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
    const freeLengths = held(feelers.antennae[0], 0, 2).targets.slice(1).map((_d, k) => antennaLength(k + 1));
    const freeLength = freeLengths.reduce((sum, length) => sum + length, 0), longest = Math.max(...freeLengths);
    expect(longest).toBeLessThan(freeLength - longest);
    const fraction = sample === 0 ? 0.6 : 0.45 + random() * 0.4;
    const offset = new THREE.Vector3(sample === 0 ? 0 : (random() - 0.5) * 0.6, 0, 1).normalize().applyQuaternion(rotation);
    const target = origin.clone().addScaledVector(root, antennaLength(0)).addScaledVector(offset, fraction * freeLength);
    const goals = feelers.antennae.map(chain => {
      chain.socket.copy(origin);
      chain.dirs.forEach(d => d.copy(root));
      return { socket: origin.clone(), target: target.clone(), weight: 1, tap: 0, spread: 0 };
    });
    const phases = feelers.chains.map(chain => Array.from(chain.phases));
    for (const chain of feelers.antennae) for (const direction of chain.targets) direction.copy(root);
    feelers.explore(frame, goals, antennaLength);
    for (const chain of feelers.antennae) {
      expect(held(chain.targets[0], 0, chain.targets.length).distanceTo(root)).toBeLessThan(1e-12);
      for (const direction of chain.targets) expect(direction.length()).toBeCloseTo(1, 12);
      expect(chain.socket.toArray()).toEqual(origin.toArray());
      for (const direction of chain.dirs) expect(direction.toArray()).toEqual(root.toArray());
      for (const velocity of chain.vels) expect(velocity.lengthSq()).toBe(0);
      expect(chain.touching.every(touch => !touch)).toBe(true);
      // Curvature is distributed smoothly across the free chain rather than folded at a sharp kink.
      let maxBend = 0;
      for (let k = 2; k < chain.targets.length; k++) {
        maxBend = Math.max(maxBend, held(chain.targets[k], k, chain.targets.length).angleTo(held(chain.targets[k - 1], k - 1, chain.targets.length)));
      }
      expect(maxBend).toBeLessThan(0.2);
    }
    expect(feelers.chains.map(chain => Array.from(chain.phases))).toEqual(phases);
    for (const chain of feelers.antennae) {
      const end = origin.clone();
      chain.targets.forEach((direction, k) => end.addScaledVector(direction, antennaLength(k)));
      expect(end.distanceTo(target), JSON.stringify({ sample, end: end.toArray(), target: target.toArray() })).toBeLessThan(0.001);
    }
  }
});

test("reaching for a near rock distributes curvature evenly across the whole free chain with no hairpin kink", () => {
  const frame = headFrame(), feelers = new Feelers(0, ANTENNA_REACH);
  feelers.aim(0, frame);
  const chain = held(feelers.antennae[1], 1, 2);
  const socket = new THREE.Vector3(0.07, 10.06, 0.2);
  const target = new THREE.Vector3(0.6, 10.0, 2.0);
  reachTarget(chain, socket, target, antennaLength, frame, 1);
  const end = socket.clone();
  let maxBend = 0;
  for (let k = 0; k < chain.targets.length; k++) {
    const dir = held(chain.targets[k], k, chain.targets.length);
    if (k >= 2) maxBend = Math.max(maxBend, dir.angleTo(held(chain.targets[k - 1], k - 1, chain.targets.length)));
    end.addScaledVector(dir, antennaLength(k));
  }
  expect(end.distanceTo(target)).toBeLessThan(1e-9);
  // Uniform arch over 39 free links at d=2.0 bends ~5 deg/joint (< 0.15 rad), vs 148 deg in a suffix-only clamp.
  expect(maxBend).toBeLessThan(0.15);
});

test("partial reach weight blends smoothly toward the goal while keeping unit directions and unreachable goals refused", () => {
  const frame = headFrame(), feelers = new Feelers(0, ANTENNA_REACH);
  const socket = new THREE.Vector3(0, 10, 0), target = new THREE.Vector3(0.5, 10, 2.5);
  const endpointAt = (weight: number): THREE.Vector3 => {
    feelers.aim(0, frame);
    const chain = held(feelers.antennae[0], 0, 2);
    if (weight > 0) reachTarget(chain, socket, target, antennaLength, frame, weight);
    const end = socket.clone();
    chain.targets.forEach((d, k) => { expect(d.length()).toBeCloseTo(1, 12); end.addScaledVector(d, antennaLength(k)); });
    return end;
  };
  const d0 = endpointAt(0).distanceTo(target);
  const dHalf = endpointAt(0.5).distanceTo(target);
  const dFull = endpointAt(1).distanceTo(target);
  expect(dHalf).toBeLessThan(d0);
  expect(dFull).toBeLessThan(1e-9);
  feelers.aim(0, frame);
  const chain = held(feelers.antennae[0], 0, 2);
  expect(() => reachTarget(chain, socket, new THREE.Vector3(0, 10, 20), antennaLength, frame, 1))
    .toThrow("FEELER_TARGET_UNREACHABLE");
});

test("full-domain reach closes tapered chains down to zero radius", () => {
  const frame = headFrame(), socket = new THREE.Vector3(0, 10, 0);
  // Tapered antenna links have inner=0; even radii below archSpan(pi) (~0.0008) must close exactly.
  for (const dist of [0, 1e-6, 1e-4, 0.01]) {
    const feelers = new Feelers(0, ANTENNA_REACH);
    feelers.aim(0, frame);
    const chain = held(feelers.antennae[0], 0, 2);
    const rootEnd = socket.clone().addScaledVector(held(chain.targets[0], 0, chain.targets.length), antennaLength(0));
    const target = rootEnd.clone().add(new THREE.Vector3(0, 0, dist));
    reachTarget(chain, socket, target, antennaLength, frame, 1);
    const end = socket.clone();
    chain.targets.forEach((d, k) => { expect(d.length()).toBeCloseTo(1, 12); end.addScaledVector(d, antennaLength(k)); });
    expect(end.distanceTo(target), `dist=${String(dist)}`).toBeLessThan(1e-9);
  }
});

test("antipodal partial blend approaches weight 1 continuously", () => {
  const frame = headFrame(), socket = new THREE.Vector3(0, 10, 0);
  // Antipodal partial blend: place target along +z with ordinary curve along +z so the arch plane
  // is (fwd, up), compute the weight=1 arch, then negate link 1 (which lies off the chord with
  // sin(a) != 0) on two identical copies and compare weight=1-1e-6 against weight=1.
  const target = socket.clone().add(new THREE.Vector3(0, 0, 2.0));
  const makeStraight = (): Feelers => {
    const f = new Feelers(0, ANTENNA_REACH);
    const c = held(f.antennae[0], 0, 2);
    for (const d of c.targets) d.set(0, 0, 1);
    return f;
  };
  const baseFeelers = makeStraight(), baseChain = held(baseFeelers.antennae[0], 0, 2);
  reachTarget(baseChain, socket, target, antennaLength, frame, 1);
  const arch1 = held(baseChain.targets[1], 1, baseChain.targets.length).clone();
  // Confirm link 1 has a substantial bow component (sin(a) != 0, where rotating about bow fails).
  expect(Math.abs(arch1.y)).toBeGreaterThan(0.5);
  const fullF = makeStraight(), fullC = held(fullF.antennae[0], 0, 2);
  const nearF = makeStraight(), nearC = held(nearF.antennae[0], 0, 2);
  held(fullC.targets[1], 1, fullC.targets.length).copy(arch1).negate();
  held(nearC.targets[1], 1, nearC.targets.length).copy(arch1).negate();
  reachTarget(fullC, socket, target, antennaLength, frame, 1);
  reachTarget(nearC, socket, target, antennaLength, frame, 1 - 1e-6);
  // Input link 1 was strictly antipodal to fullC's arch direction.
  expect(arch1.clone().negate().dot(held(fullC.targets[1], 1, fullC.targets.length))).toBeLessThan(-1 + 1e-12);
  for (let k = 1; k < nearC.targets.length; k++) {
    const diff = held(nearC.targets[k], k, nearC.targets.length).distanceTo(held(fullC.targets[k], k, fullC.targets.length));
    expect(diff, `link ${String(k)}`).toBeLessThan(1e-4);
  }
});

test("near-collinear and near-antiparallel curves retain closure and frame covariance across the free reach domain", () => {
  const random = seededRandom(713);
  for (const sign of [-1, 1]) for (const radius of [0, 1e-6, 1e-4, 0.01, 0.6, 1]) {
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(random(), random() * 6, random()));
    const translation = new THREE.Vector3(random() * 20, random() * 20, random() * 20);
    const baseline = new Feelers(0, ANTENNA_REACH), rotated = new Feelers(0, ANTENNA_REACH);
    const frame = headFrame(), moved = headFrame();
    moved.head.fwd.applyQuaternion(rotation); moved.head.up.applyQuaternion(rotation); moved.head.right.applyQuaternion(rotation);
    moved.headQuat.copy(rotation);
    const a = held(baseline.antennae[0], 0, 2), b = held(rotated.antennae[0], 0, 2);
    const ordinary = new THREE.Vector3(5e-7, 0, sign).normalize();
    a.targets.forEach(d => d.copy(ordinary));
    b.targets.forEach(d => d.copy(ordinary).applyQuaternion(rotation));
    const root = ordinary.clone().multiplyScalar(antennaLength(0));
    const far = a.targets.slice(1).reduce((sum, _d, k) => sum + antennaLength(k + 1), 0);
    const d = radius >= 0.6 ? radius * far : radius;
    const goal = root.clone().add(new THREE.Vector3(0, 0, d));
    const movedGoal = goal.clone().applyQuaternion(rotation).add(translation);
    reachTarget(a, new THREE.Vector3(), goal, antennaLength, frame);
    reachTarget(b, translation, movedGoal, antennaLength, moved);
    expect(held(a.targets[0], 0, a.targets.length).toArray()).toEqual(ordinary.toArray());
    expect(held(b.targets[0], 0, b.targets.length).distanceTo(ordinary.clone().applyQuaternion(rotation))).toBeLessThan(1e-14);
    const end = new THREE.Vector3(), movedEnd = translation.clone();
    a.targets.forEach((direction, k) => {
      const transformed = held(b.targets[k], k, b.targets.length);
      expect(direction.length()).toBeCloseTo(1, 12);
      expect(transformed.length()).toBeCloseTo(1, 12);
      expect(transformed.distanceTo(direction.clone().applyQuaternion(rotation))).toBeLessThan(1e-8);
      // At the true outer boundary every free link must point along the chord.
      if (radius === 1 && k > 0) expect(direction.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-10);
      end.addScaledVector(direction, antennaLength(k));
      movedEnd.addScaledVector(transformed, antennaLength(k));
    });
    expect(end.distanceTo(goal)).toBeLessThan(1e-10);
    expect(movedEnd.distanceTo(movedGoal)).toBeLessThan(1e-10);
  }
});

test("an uncertifiable reach plane is rejected before changing the target curve", () => {
  const feelers = new Feelers(0, ANTENNA_REACH), frame = headFrame();
  const chain = held(feelers.antennae[0], 0, 2);
  chain.targets.forEach(d => d.set(0, 0, 1));
  // Deliberately violate the frame assumption: neither pole spans a plane with the chord.
  frame.head.up.set(0, 0, 1); frame.head.right.set(0, 0, 1);
  const before = chain.targets.map(d => d.toArray());
  expect(() => reachTarget(chain, new THREE.Vector3(), new THREE.Vector3(0, 0, 2), antennaLength, frame))
    .toThrow("FEELER_TARGET_UNCONVERGED");
  expect(chain.targets.map(d => d.toArray())).toStrictEqual(before);
});

test("a dominant free link excludes the inner sphere without changing any target", () => {
  const chain = new Chain(3, ANTENNA_TUNING, []), frame = headFrame();
  chain.targets.forEach(d => d.set(0, 0, 1));
  // Held root length 1, then free lengths 3 and 1: their triangle inequality admits [2,4].
  const length = (k: number): number => k === 1 ? 3 : 1;
  const before = chain.targets.map(d => d.toArray());
  expect(() => reachTarget(chain, new THREE.Vector3(), new THREE.Vector3(0, 0, 2.5), length, frame))
    .toThrow("FEELER_TARGET_UNREACHABLE");
  expect(chain.targets.map(d => d.toArray())).toStrictEqual(before);
});

test("vertical and cancelled ordinary bows choose a valid head plane and retain exact closure", () => {
  const frame = headFrame(), socket = new THREE.Vector3();
  for (const vertical of [false, true]) {
    const chain = new Chain(4, ANTENNA_TUNING, []);
    // Three unit free links have mean cumulative length 2. A y=-3/8 ordinary direction
    // cancels the +3/4 upward bow bias, leaving a collinear +Z bow. A vertical ordinary
    // curve instead makes the chord parallel to head.up and needs the head.right plane.
    const ordinary = vertical ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, -3 / 8, Math.sqrt(55) / 8);
    chain.targets.forEach(d => d.copy(ordinary));
    const chord = vertical ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const goal = ordinary.clone().addScaledVector(chord, 2);
    reachTarget(chain, socket, goal, () => 1, frame);
    const end = socket.clone();
    chain.targets.forEach(d => { expect(d.length()).toBeCloseTo(1, 12); end.add(d); });
    expect(end.distanceTo(goal)).toBeLessThan(1e-10);
    expect(held(chain.targets[0], 0, 4).toArray()).toEqual(ordinary.toArray());
    for (const d of chain.targets.slice(1)) expect(vertical ? d.z : d.x).toBe(0);
  }
});

test("a partial blend of an already straight full-reach curve leaves it unchanged", () => {
  const chain = new Chain(4, ANTENNA_TUNING, []), frame = headFrame();
  chain.targets.forEach(d => d.set(0, 0, 1));
  const before = chain.targets.map(d => d.toArray());
  reachTarget(chain, new THREE.Vector3(), new THREE.Vector3(0, 0, 4), () => 1, frame, 0.5);
  expect(chain.targets.map(d => d.toArray())).toStrictEqual(before);
});

test("an admitted inner-boundary goal that does not converge is refused before target publication", () => {
  const chain = new Chain(4, ANTENNA_TUNING, []), frame = headFrame();
  const lengths = [1, 3, 1, 1];
  chain.targets.forEach(d => d.set(0, 0, 1));
  chain.settle();
  const before = chain.targets.map(d => d.toArray());
  // Free lengths3,1,1 admit radius1 by triangle inequality. Their fully folded limit is
  // geometrically feasible, but the bounded iterative fit need not reach it to tolerance.
  // Independent scalar analysis identifies this input; no measured residual is the oracle.
  expect(() => reachTarget(chain, new THREE.Vector3(), new THREE.Vector3(0, 0, 2),
    k => held(lengths[k], k, lengths.length), frame))
    .toThrow("FEELER_TARGET_UNCONVERGED: reach closure did not meet endpoint tolerance");
  expect(chain.targets.map(d => d.toArray())).toStrictEqual(before);
  expect(chain.dirs.map(d => d.toArray())).toStrictEqual(before);
  for (const v of [...chain.vels, ...chain.angVels]) expect(v.lengthSq()).toBe(0);
});

test("finite links whose planar coordinates cancel still publish unit links with a certified endpoint", () => {
  const chain = new Chain(4, ANTENNA_TUNING, []), frame = headFrame();
  const lengths = [1, 2 ** -51, 2 ** 22, 8], goal = new THREE.Vector3(0, 0, 1 + 2 ** 22);
  chain.targets.forEach(d => d.set(0, 0, 1));
  chain.settle();
  // An extreme positive finite ratio in the generic API, not biological antenna geometry.
  // The short link is below the coordinate precision of the long link. The expected result
  // is finite unit directions and closure to the requested point, not a particular fitted pose.
  reachTarget(chain, new THREE.Vector3(), goal, k => held(lengths[k], k, lengths.length), frame);
  const end = new THREE.Vector3();
  chain.targets.forEach((d, k) => {
    expect(d.length()).toBeCloseTo(1, 12);
    end.addScaledVector(d, held(lengths[k], k, lengths.length));
  });
  expect(end.distanceTo(goal)).toBeLessThanOrEqual(1e-7);
  expect(held(chain.targets[0], 0, 4).toArray()).toEqual([0, 0, 1]);
  expect(chain.dirs.map(d => d.toArray())).toEqual([[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]]);
  for (const v of [...chain.vels, ...chain.angVels]) expect(v.lengthSq()).toBe(0);
});

test("a single free link within numerical admission retains its exact length without iterative folding", () => {
  const chain = new Chain(2, ANTENNA_TUNING, []), frame = headFrame();
  chain.targets.forEach(d => d.set(0, 0, 1));
  // One unit free link reaches only radius1. A deficit5e-10 is inside the explicit1e-9
  // admission allowance; it cannot fold, so the certified result must retain the unit link.
  const goal = new THREE.Vector3(0, 0, 2 - 5e-10);
  reachTarget(chain, new THREE.Vector3(), goal, () => 1, frame);
  expect(chain.targets.map(d => d.toArray())).toEqual([[0, 0, 1], [0, 0, 1]]);
  expect(new THREE.Vector3(0, 0, 2).distanceTo(goal)).toBeLessThan(1e-9);
});

test("a rock inside planar reach is not probed when its whole surface is beyond socket reach", () => {
  const feelers = new Feelers(0, ANTENNA_REACH), frame = headFrame(), sense = new AntennalSensing();
  const length = held(feelers.antennae[0], 0, 2).targets.reduce((sum, _d, k) => sum + antennaLength(k), 0);
  const rock = { kind: "rock" as const, x: 0, z: 0.8 * length + 0.3, y: frame.head.y - 0.8 * length - 0.5,
    r: 0.3, env: new Float32Array(8).fill(0.5) };
  const body = new Body(new Ground(new TreeLayout([])), [rock], ORIGIN_START);
  const matrix = new THREE.Matrix4().makeTranslation(0, frame.head.y, 0);
  feelers.aim(0, frame);
  antennaSockets(matrix, feelers, (_chain, _side, socket) => {
    const horizontal = Math.hypot(socket.x - rock.x, socket.z - rock.z) - rock.r;
    const vertical = socket.y - rock.y - 0.5;
    expect(Math.hypot(horizontal, vertical)).toBeGreaterThan(length);
  });
  sense.prepare(FEELER_STEP, frame, body, feelers, matrix);
  expect(sense.probeDistances).toEqual([0, 0]);
  rock.y = frame.head.y;
  feelers.aim(0, frame);
  sense.prepare(FEELER_STEP, frame, body, feelers, matrix);
  for (const distance of sense.probeDistances) {
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeLessThan(length);
  }
});

test("a point within total length is not probed when the held first article leaves too little reach", () => {
  const feelers = new Feelers(0, ANTENNA_REACH), frame = headFrame(), sense = new AntennalSensing();
  const length = held(feelers.antennae[0], 0, 2).targets.reduce((sum, _d, k) => sum + antennaLength(k), 0);
  const rock = { kind: "rock" as const, x: 0, z: length - 0.05 + 0.3, y: frame.head.y - 1,
    r: 0.3, env: new Float32Array(8).fill(2) };
  const body = new Body(new Ground(new TreeLayout([])), [rock], ORIGIN_START);
  const matrix = new THREE.Matrix4().makeTranslation(0, frame.head.y, 0);
  for (const chain of feelers.antennae) for (const direction of chain.targets) direction.set(0, 0, -1);
  antennaSockets(matrix, feelers, (chain, _side, socket) => {
    const end = socket.clone().addScaledVector(held(chain.targets[0], 0, chain.targets.length), antennaLength(0));
    expect(socket.distanceTo(new THREE.Vector3(rock.x, socket.y, rock.z - rock.r))).toBeLessThan(length);
    expect(Math.hypot(end.x - rock.x, end.z - rock.z) - rock.r).toBeGreaterThan(length - antennaLength(0));
  });
  sense.prepare(FEELER_STEP, frame, body, feelers, matrix);
  expect(sense.probeDistances).toEqual([0, 0]);
  for (const chain of feelers.antennae) for (const direction of chain.targets) direction.set(0, 0, 1);
  sense.prepare(FEELER_STEP, frame, body, feelers, matrix);
  for (const distance of sense.probeDistances) {
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeLessThan(length);
  }
});
