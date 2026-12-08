/**
 * Unit coverage for poseLegSmooth (src/leg-pose.ts, board task f85fd63e): verifies smooth single-step
 * knee rotation across large target bends in both directions, alternate-side clearance when the direct
 * step hits an obstacle, holding the prior bend when both stepped directions are blocked, falling back
 * to the fresh pose when the prior bend itself enters a solid, straight-leg passthrough, and zero-prior
 * initialization.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../src/body.js";
import { BUG_SCALE, LEG, legScale } from "../src/dimensions.js";
import { Ground } from "../src/ground.js";
import { MAX_KNEE_STEP, UP, ankleInboard, keepOnSideUnfolded, poseLeg, poseLegSmooth, type LegPose } from "../src/leg-pose.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";

const newPose = (): LegPose => ({
  knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
  out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
});

function makeBody(rocks: readonly Obstacle[] = []): Body {
  const ground = new Ground(new TreeLayout([]));
  return new Body(ground, rocks, ORIGIN_START);
}

/** Place a narrow tall post centered at (p.x, p.z) reaching above p.y. */
function postAt(p: THREE.Vector3, radius = 0.08, topPad = 0.2): Obstacle {
  const y = terrainHeight(p.x, p.z);
  return { kind: "rock", x: p.x, z: p.z, y, r: radius, env: new Float32Array(8).fill(Math.max(0.5, p.y - y + topPad)) };
}

/** Compute the unit knee bend direction perpendicular to hip -> ankle. */
function bendDir(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): THREE.Vector3 {
  const d = ankle.clone().sub(hip).normalize();
  const off = knee.clone().sub(hip);
  return off.addScaledVector(d, -off.dot(d)).normalize();
}

describe("poseLegSmooth", () => {
  test("initializes from zero prevBend, tracks small bends directly, and passes straight legs through", () => {
    const body = makeBody();
    const hip = new THREE.Vector3(0, terrainHeight(0, 0) + 1.5, 0);
    const foot = new THREE.Vector3(0.9 * BUG_SCALE, terrainHeight(0.9 * BUG_SCALE, 0), 0);
    const prev = new THREE.Vector3();
    const raw = newPose(), smooth = newPose();
    poseLeg(body, 8, hip, foot, UP, UP, raw);
    poseLegSmooth(body, 8, hip, foot, UP, UP, prev, smooth);
    expect(smooth.knee.distanceTo(raw.knee)).toBeLessThan(1e-12);
    expect(prev.length()).toBeCloseTo(1, 9);

    // Small foot move (< MAX_KNEE_STEP) tracks the new target directly.
    const foot2 = foot.clone().add(new THREE.Vector3(0.02, 0, 0.02));
    poseLeg(body, 8, hip, foot2, UP, UP, raw);
    poseLegSmooth(body, 8, hip, foot2, UP, UP, prev, smooth);
    expect(smooth.knee.distanceTo(raw.knee)).toBeLessThan(1e-12);

    // Collinear prevBend parallel to hip -> ankle re-initializes cleanly to raw target bend.
    const d = raw.ankle.clone().sub(hip).normalize();
    const collinear = d.clone();
    poseLegSmooth(body, 8, hip, foot2, UP, UP, collinear, smooth);
    expect(smooth.knee.distanceTo(raw.knee)).toBeLessThan(1e-12);
    expect(collinear.length()).toBeCloseTo(1, 9);
  });

  test("steps smoothly by MAX_KNEE_STEP in both + and - rotation directions", () => {
    const body = makeBody();
    const hip = new THREE.Vector3(0, terrainHeight(0, 0) + 2.5, 0);
    const foot = new THREE.Vector3(0.9 * BUG_SCALE, terrainHeight(0.9 * BUG_SCALE, 0) + 1.6, 0);
    const raw = newPose();
    poseLeg(body, 8, hip, foot, UP, UP, raw);
    const d = raw.ankle.clone().sub(hip).normalize();
    const want = bendDir(hip, raw.knee, raw.ankle);

    for (const dirSign of [1, -1] as const) {
      const startBend = want.clone().applyAxisAngle(d, -dirSign * 1.2);
      const prev = startBend.clone();
      const smooth = newPose();
      poseLegSmooth(body, 8, hip, foot, UP, UP, prev, smooth);
      const got = bendDir(hip, smooth.knee, smooth.ankle);
      const stepAng = Math.acos(Math.max(-1, Math.min(1, startBend.dot(got))));
      expect(stepAng).toBeCloseTo(MAX_KNEE_STEP, 6);
      expect(got.dot(want)).toBeGreaterThan(startBend.dot(want));
      const ls = legScale(8);
      expect(smooth.knee.distanceTo(hip)).toBeCloseTo(LEG.femur * ls, 6);
      expect(smooth.knee.distanceTo(smooth.ankle)).toBeCloseTo(LEG.tibia * ls, 6);
    }
  });

  test("tries opposite step, then holds prevBend, then falls back to want when obstacles block smoothing", () => {
    const open = makeBody();
    const hip = new THREE.Vector3(0, terrainHeight(0, 0) + 2.8, 0);
    const foot = new THREE.Vector3(0.9 * BUG_SCALE, terrainHeight(0.9 * BUG_SCALE, 0) + 1.9, 0);
    const raw = newPose();
    poseLeg(open, 8, hip, foot, UP, UP, raw);
    const d = raw.ankle.clone().sub(hip).normalize();
    const want = bendDir(hip, raw.knee, raw.ankle);
    const along = raw.knee.clone().sub(hip).dot(d);
    const off = raw.knee.clone().sub(hip).addScaledVector(d, -along).length();
    const kneeAt = (b: THREE.Vector3): THREE.Vector3 => hip.clone().addScaledVector(d, along).addScaledVector(b, off);

    const startBend = want.clone().applyAxisAngle(d, -1.2);
    const plusBend = startBend.clone().applyAxisAngle(d, MAX_KNEE_STEP);
    const minusBend = startBend.clone().applyAxisAngle(d, -MAX_KNEE_STEP);
    const plusWideBend = startBend.clone().applyAxisAngle(d, MAX_KNEE_STEP * 1.6);

    // 1. Block +MAX_KNEE_STEP only -> takes -MAX_KNEE_STEP.
    const bodyMinus = makeBody([postAt(kneeAt(plusBend))]);
    const prevMinus = startBend.clone(), smoothMinus = newPose();
    poseLegSmooth(bodyMinus, 8, hip, foot, UP, UP, prevMinus, smoothMinus);
    expect(bendDir(hip, smoothMinus.knee, smoothMinus.ankle).distanceTo(minusBend)).toBeLessThan(1e-6);

    // 2. Block both +MAX_KNEE_STEP and -MAX_KNEE_STEP -> holds startBend.
    const bodyHold = makeBody([postAt(kneeAt(plusBend)), postAt(kneeAt(minusBend))]);
    const prevHold = startBend.clone(), smoothHold = newPose();
    poseLegSmooth(bodyHold, 8, hip, foot, UP, UP, prevHold, smoothHold);
    expect(bendDir(hip, smoothHold.knee, smoothHold.ankle).distanceTo(startBend)).toBeLessThan(1e-6);

    // 3. Block +MAX_KNEE_STEP, -MAX_KNEE_STEP, and startBend -> takes +1.6 * MAX_KNEE_STEP before snapping.
    const bodyWide = makeBody([postAt(kneeAt(plusBend), 0.04), postAt(kneeAt(minusBend), 0.04), postAt(kneeAt(startBend), 0.04)]);
    const prevWide = startBend.clone(), smoothWide = newPose();
    poseLegSmooth(bodyWide, 8, hip, foot, UP, UP, prevWide, smoothWide);
    expect(bendDir(hip, smoothWide.knee, smoothWide.ankle).distanceTo(plusWideBend)).toBeLessThan(1e-6);

    // 4. Block all smoothed bends -> falls back to raw want.
    const bodySnap = makeBody([postAt(kneeAt(plusBend), 0.04), postAt(kneeAt(minusBend), 0.04), postAt(kneeAt(startBend), 0.04), postAt(kneeAt(plusWideBend), 0.04)]);
    const prevSnap = startBend.clone(), smoothSnap = newPose();
    poseLegSmooth(bodySnap, 8, hip, foot, UP, UP, prevSnap, smoothSnap);
    expect(bendDir(hip, smoothSnap.knee, smoothSnap.ankle).distanceTo(want)).toBeLessThan(1e-6);
  });

  test("keepOnSideUnfolded pushes an inboard/wrong-side swinging foot back to its own side before unfolding", () => {
    const hip = new THREE.Vector3(0, 1, 0);
    const fwd = new THREE.Vector3(0, 0, 1);
    // For side = -1 (left) facing +Z with UP = +Y, outward lateral vector is cross(UP, fwd) * (-1) = (-1, 0, 0).
    const wrongSideFoot = new THREE.Vector3(0.05, 0.2, 0.1);
    keepOnSideUnfolded(8, -1, hip, fwd, UP, UP, wrongSideFoot, 0.1);
    expect(wrongSideFoot.x).toBeLessThanOrEqual(-ankleInboard(8) + 1e-9);

    // A foot already cleanly outside on its own side stays on its own side.
    const goodFoot = new THREE.Vector3(-0.9, 0.2, 0.1);
    keepOnSideUnfolded(8, -1, hip, fwd, UP, UP, goodFoot, 0.1);
    expect(goodFoot.x).toBeCloseTo(-0.9, 6);
  });
});
