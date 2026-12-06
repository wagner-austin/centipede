/**
 * The meshes as skeleton.ts poses them from a real game's walked, turning centipede in Chromium: each back
 * plate stands on its own plate's pose, raised BODY.tergiteY and 0.01 ahead; each ring of the flank tube is
 * centred on the spine where that ring lies along it (its points, at 18 even turns round it, cancel out in
 * pairs across both axes); and each leg's tarsus is four bones chained from its ankle, each starting where
 * the one before it ends, 0.0075 thick at the ankle and 0.0012 thinner a bone, times the leg's scale.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { BODY, BUG_SCALE, TAIL_S, TARSUS_BONES, legScale } from "../../src/dimensions.js";
import { CORE_RADIAL, CORE_RINGS, buildModel } from "../../src/model.js";
import { writeBody, writeLegs } from "../../src/skeleton.js";
import { newStats } from "../../src/stats.js";
import { newPose } from "../../src/trail.js";
import type { Game } from "../../src/game.js";
import { makeGame } from "./page.js";

/** Where along the spine ring r lies: evenly from -0.1 * BUG_SCALE to 0.02 * BUG_SCALE behind TAIL_S. */
const ringS = (r: number): number => -0.1 * BUG_SCALE + ((TAIL_S + 0.12 * BUG_SCALE) * r) / (CORE_RINGS - 1);

/** A game whose centipede has walked two seconds on a turn. */
function walked(): Game {
  const g = makeGame();
  g.stick.updatePosition(0.6, -1);
  for (let k = 0; k < 120; k++) g.tick(1 / 60);
  return g;
}

test("each back plate stands on its own plate's pose, and each ring of the flank is centred on the spine", () => {
  const g = walked(), model = buildModel(new THREE.Scene()), body = g.bug.body;
  writeBody(model, body);
  const m = new THREE.Matrix4(), at = new THREE.Vector3();
  const plates = body.plateMats.map((plate, k) => {
    model.tergites.getMatrixAt(k, m);
    at.setFromMatrixPosition(m);
    const want = new THREE.Vector3(0, BODY.tergiteY, 0.01 * BUG_SCALE).applyMatrix4(plate);
    expect(at.distanceTo(want)).toBeLessThan(1e-5);
    return want;
  });
  // the plates' poses are eight places, so standing on its own is not standing on any
  expect(plates.every((p, k) => plates.every((q, j) => j === k || p.distanceTo(q) > 0.01))).toBe(true);
  const pos = model.core.geometry.getAttribute("position"), centre = newPose(), mean = new THREE.Vector3(), p = new THREE.Vector3();
  for (let r = 0; r < CORE_RINGS; r++) {
    mean.set(0, 0, 0);
    for (let k = 0; k < CORE_RADIAL; k++) mean.add(p.fromBufferAttribute(pos, r * CORE_RADIAL + k));
    mean.divideScalar(CORE_RADIAL);
    body.trail.pose(ringS(r), centre);
    expect(mean.distanceTo(p.set(centre.x, centre.y, centre.z))).toBeLessThan(1e-5);
  }
});

test("each tarsus is four bones chained from the ankle, tapering 0.0012 a bone from 0.0075 times the leg's scale", () => {
  const g = walked(), model = buildModel(new THREE.Scene()), legs = g.bug.gait.legs;
  writeLegs(model, g.bug.body, legs, newStats());
  const m = new THREE.Matrix4(), start = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  const end = new THREE.Vector3();
  legs.forEach((leg, idx) => {
    end.copy(leg.ankle);
    for (let k = 0; k < TARSUS_BONES; k++) {
      model.tarsus.getMatrixAt(idx * TARSUS_BONES + k, m);
      m.decompose(start, turn, size);
      // a bone is the unit upright bone turned and stretched onto its span, so it ends size.y along its turn
      expect(start.distanceTo(end)).toBeLessThan(1e-5);
      expect(size.x).toBeCloseTo((0.0075 - 0.0012 * k) * BUG_SCALE * legScale(leg.i), 6);
      end.copy(start).add(new THREE.Vector3(0, size.y, 0).applyQuaternion(turn));
    }
  });
});
