/**
 * The meshes as skeleton.ts poses them from a real game's walked, turning centipede in Chromium: each back
 * plate stands on its own plate's pose, raised BODY.tergiteY and 0.01 ahead; each ring of the flank tube is
 * centred on the spine where that ring lies along it (its points, at 18 even turns round it, cancel out in
 * pairs across both axes); the tube is closed at both ends, its end rings drawn in to a hair's width
 * round a quarter circle; each belly plate lies within the flank's width; and each leg's tarsus is seven
 * bones chained from its ankle, each starting where the one before it ends, 0.0072 thick at the ankle
 * and tapering evenly to 0.0026 at the seventh, times the leg's scale.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { BODY, BUG_SCALE, SEGMENTS, TAIL_S, TARSUS_BONES, legScale, segWidth } from "../../src/dimensions.js";
import { CORE_RADIAL, CORE_RINGS, buildModel } from "../../src/model.js";
import { CAP_RINGS, endCap, writeBody, writeLegs } from "../../src/skeleton.js";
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

test("the end-cap share is a quarter circle from a hair at the end ring to full width three rings in", () => {
  // sqrt(1 - (1 - k/3)^2): 0 at the end (held at 0.02), sqrt(5)/3 one ring in, sqrt(8)/3 two in, 1 from three in
  expect(CAP_RINGS).toBe(3);
  expect(endCap(0)).toBe(0.02);
  expect(endCap(1)).toBeCloseTo(Math.sqrt(5) / 3, 12);
  expect(endCap(2)).toBeCloseTo(Math.sqrt(8) / 3, 12);
  expect(endCap(3)).toBe(1);
  expect(endCap(40)).toBe(1);
});

test("the flank tube is closed at both ends and each belly plate lies within the flank beside it", () => {
  const g = walked(), model = buildModel(new THREE.Scene()), body = g.bug.body;
  writeBody(model, body);
  const pos = model.core.geometry.getAttribute("position"), centre = newPose(), p = new THREE.Vector3(), c = new THREE.Vector3();
  /** The farthest any point of ring r lies from the spine. */
  const reach = (r: number): number => {
    body.trail.pose(ringS(r), centre);
    c.set(centre.x, centre.y, centre.z);
    let far = 0;
    for (let k = 0; k < CORE_RADIAL; k++) far = Math.max(far, p.fromBufferAttribute(pos, r * CORE_RADIAL + k).distanceTo(c));
    return far;
  };
  // an open tube's end ring was 0.7 * 0.82 of the first segment's half-width across, 0.155 at this scale;
  // closed, it is 0.02 of that, and widens ring by ring to the body's own width
  const open = 0.7 * 0.82 * segWidth(0);
  for (const [end, step] of [[0, 1], [CORE_RINGS - 1, -1]] as const) {
    expect(reach(end)).toBeLessThan(0.021 * open);
    expect(reach(end + step)).toBeGreaterThan(reach(end) * 10);
    // sqrt(5)/3 of the width one ring in against all of it three in: a third wider, past the 7% a joint pinches
    expect(reach(end + 3 * step)).toBeGreaterThan(reach(end + step) * 1.15);
  }
  // a belly plate is a unit plate scaled to its half-width: 0.6 of its segment's, 0.45 on the last,
  // inside the flank's 0.82 of it (and the 0.45 * 0.82 the flank narrows to behind the last segment)
  const m = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  for (let i = 0; i < SEGMENTS; i++) {
    model.sternites.getMatrixAt(i, m);
    m.decompose(at, turn, size);
    const last = i === SEGMENTS - 1;
    expect(size.x).toBeCloseTo(segWidth(i) * (last ? 0.45 : 0.6), 6);
    expect(size.x).toBeLessThan(0.82 * segWidth(i));
    expect(size.z).toBeCloseTo((last ? 0.07 : 0.12) * BUG_SCALE, 6);
  }
});

test("each tarsus is seven bones chained from the ankle, tapering evenly from 0.0072 to 0.0026 times the leg's scale", () => {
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
      expect(size.x).toBeCloseTo((0.0072 - (0.0046 * k) / 6) * BUG_SCALE * legScale(leg.i), 6);
      end.copy(start).add(new THREE.Vector3(0, size.y, 0).applyQuaternion(turn));
    }
  });
});
