/** An obstacle between endpoints distinguishes whole-tube clearance from the old endpoint lifting. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../../src/body.js";
import { ANTENNA_ARTICLES } from "../../src/dimensions.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../../src/feeler-motion.js";
import { antennaLength, antennaRadius, writeAntennae } from "../../src/feelers.js";
import { Ground } from "../../src/ground.js";
import { buildModel } from "../../src/model.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { ORIGIN_START } from "../../src/start.js";
import { poseMatrix } from "../../src/trail.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { held } from "../../src/util.js";
import { eulerPose } from "../pose-fixture.js";
import { drawn } from "./feeler-measure.js";
import { referenceAntennae } from "./reference-feelers.js";

test("a narrow rock between clear endpoints exposes the old tube while the current renderer clears the same curve at fixed length", () => {
  const rocks: Obstacle[] = [], body = new Body(new Ground(new TreeLayout([])), rocks, ORIGIN_START);
  // A fixed elevated pose keeps soil out of this counterexample. Both implementations read this
  // same body, head matrix and environment; the current renderer receives the old initial curve.
  const head = eulerPose(0, 3, 0, 0, 0, 0), headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
  poseMatrix(head, headMat, headQuat);
  const old = buildModel(new THREE.Scene()), current = buildModel(new THREE.Scene());
  const out = { points: Array.from({ length: 20 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] };
  const reference = (): void => referenceAntennae({ mesh: old.antennae, body, headPose: head, headMat, headQuat, t: 0, v: 0.8, ...out });
  reference();
  const feelers = new Feelers(FEELER_RATE, ANTENNA_REACH);
  feelers.antennae.forEach((chain, side) => chain.dirs.forEach((d, k) => d.copy(drawn(old.antennae, side * ANTENNA_ARTICLES + k).dir)));

  // The 36th article is beyond the old 1.8-unit probe neighborhood. A cylindrical rock at its
  // midpoint, a quarter of its planar span in radius, leaves both endpoints outside the footprint.
  // Its top is 0.02 above that midpoint: endpoint-only lifting therefore cannot clear the interior.
  const index = 35, before = drawn(old.antennae, index), middle = before.start.clone().lerp(before.end, 0.5);
  const radius = Math.hypot(before.end.x - before.start.x, before.end.z - before.start.z) / 4;
  const base = body.ground.stones.surface(middle.x, middle.z);
  const rock: Obstacle = { kind: "rock", x: middle.x, z: middle.z, y: base, r: radius,
    env: new Float32Array(8).fill(middle.y + 0.02 - base) };
  expect(Math.hypot(rock.x - head.x, rock.z - head.z) - radius).toBeGreaterThan(1.8);
  rocks.push(rock);
  reference();

  // Measure the final old geometry, not the proposed obstacle alone: preceding endpoint corrections
  // must not have displaced the selected segment away from it. Its endpoints clear but its middle dips.
  const legacy = drawn(old.antennae, index), interior = legacy.start.clone().lerp(legacy.end, 0.5);
  expect(legacy.start.distanceTo(before.start)).toBeLessThan(1e-6);
  expect(legacy.end.distanceTo(before.end)).toBeLessThan(1e-6);
  for (const p of [legacy.start, legacy.end]) expect(Math.hypot(p.x - rock.x, p.z - rock.z)).toBeGreaterThan(radius);
  const oldDip = rockTopAt(rock, interior.x, interior.z) + antennaRadius(index) - interior.y;
  // The original historical-dip threshold is retained (upheld test claim 6eb95b8b).
  expect(oldDip).toBeGreaterThan(0.1 * antennaRadius(ANTENNA_ARTICLES - 1));

  writeAntennae(current.antennae, headMat, body, feelers, out);
  let changed = 0;
  for (let i = 0; i < 2 * ANTENNA_ARTICLES; i++) {
    const a = drawn(current.antennae, i), k = i % ANTENNA_ARTICLES;
    expect(a.end.distanceTo(a.start)).toBeCloseTo(antennaLength(k), 5);
    const dirs = held(feelers.antennae[Math.floor(i / ANTENNA_ARTICLES)], Math.floor(i / ANTENNA_ARTICLES), feelers.antennae.length).dirs;
    changed = Math.max(changed, a.dir.angleTo(held(dirs[k], k, dirs.length)));
    for (let s = 0; s <= 32; s++) {
      const p = a.start.clone().lerp(a.end, s / 32);
      const floor = Math.max(body.ground.stones.surface(p.x, p.z), rockTopAt(rock, p.x, p.z));
      expect(p.y - floor - antennaRadius(k)).toBeGreaterThanOrEqual(0);
    }
  }
  // The modern renderer had to correct the supplied curve, rather than pass on a different pose.
  expect(changed).toBeGreaterThan(0.01);
});
