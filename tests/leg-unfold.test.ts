/**
 * keepUnfolded and unfoldedReach (src/leg-pose.ts), the inner limit a swinging foot is held to (board
 * task 94125c22). A foot whose ankle, as placeTarsus stands it, lies nearer the hip than the limit is
 * pushed straight out from the hip, along the ground, until the ankle lies exactly at the limit; any
 * other foot is left exactly where it is. The limit is the given share of the way from fully folded
 * (femur minus tibia) to straight, and for an ankle above the hip also the distance at which the femur
 * stands at a right angle to the hip-to-ankle line, so it never points back away from the ankle. Every
 * distance here is read off placeTarsus's ankle, and the right angle is judged by the law of cosines on
 * femur, tibia and that distance, worked here, not by unfoldedReach's arithmetic.
 *
 * The named example is the reported pose: leg 0 on the right, its hip and ankle as a scratch probe
 * logged them on the trees branch at own 204.70 s of the walk begun 3.5 s late, where the leg was
 * folded past fully folded and its knee lay 0.10 under the soil.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LEG, legScale } from "../src/dimensions.js";
import { UP, ankleRise, keepUnfolded, placeTarsus, unfoldedReach, type LegPose } from "../src/leg-pose.js";
import { seededRandom } from "../src/world/random.js";

/** The share a landing may fold its leg to, as gait.ts's FOLD_LAND states it. */
const FOLD = 0.1;

/** Leg i's femur and tibia. */
function bones(i: number): { a: number; b: number } {
  const ls = legScale(i);
  return { a: LEG.femur * ls, b: LEG.tibia * ls };
}

/** The hip-to-ankle distance `fold` of the way from leg i fully folded to straight. */
function foldReach(i: number, fold: number): number {
  const { a, b } = bones(i), folded = Math.abs(a - b);
  return folded + fold * (a + b - folded);
}

/** The cosine of the angle at the hip between the femur and the line to an ankle `d` away, from the three lengths. */
function hipCos(i: number, d: number): number {
  const { a, b } = bones(i);
  return (a * a + d * d - b * b) / (2 * a * d);
}

/** The ankle placeTarsus stands on `foot`. */
function ankleOn(i: number, hip: THREE.Vector3, foot: THREE.Vector3): THREE.Vector3 {
  const pose: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
  placeTarsus(i, hip, foot, UP, pose);
  return pose.ankle;
}

/**
 * The foot placeTarsus stands leg i's ankle on at `ankle`: the tarsus slopes up and in from the foot,
 * so the foot lies below the ankle and out beyond it along the ankle's bearing from the hip.
 */
function footUnder(i: number, hip: THREE.Vector3, ankle: THREE.Vector3): THREE.Vector3 {
  const probe = new THREE.Vector3(ankle.x, 0, ankle.z);
  return ankle.clone().add(probe.clone().sub(ankleOn(i, hip, probe)));
}

describe("a foot whose ankle lies nearer its hip than the limit", () => {
  test("the reported pose, its ankle just above the hip, is pushed out until the femur stands at a right angle", () => {
    const hip = new THREE.Vector3(51.107, 0.272, 32.540), ankle = new THREE.Vector3(51.113, 0.317, 32.553);
    const foot = footUnder(0, hip, ankle), was = ankleOn(0, hip, foot).distanceTo(hip);
    expect(was).toBeCloseTo(ankle.distanceTo(hip), 9);
    // nearer than fully folded: the femur points back away from the ankle
    expect(was).toBeLessThan(foldReach(0, 0));
    expect(hipCos(0, was)).toBeLessThan(-0.9);
    const before = foot.clone();
    keepUnfolded(0, hip, foot, new THREE.Vector3(49.987, -0.028, 32.435), UP, FOLD);
    const now = ankleOn(0, hip, foot).distanceTo(hip);
    // the right angle lies farther out than the fold limit for this leg, so it is the one reached
    expect(now).toBeGreaterThan(foldReach(0, FOLD));
    expect(hipCos(0, now)).toBeCloseTo(0, 9);
    // straight out along its own bearing from the hip, along the ground
    const ux = before.x - hip.x, uz = before.z - hip.z, gx = foot.x - hip.x, gz = foot.z - hip.z;
    expect(Math.abs(ux * gz - uz * gx)).toBeLessThan(1e-12);
    expect(ux * gx + uz * gz).toBeGreaterThan(0);
    expect(foot.y).toBe(before.y);
  });

  test("an ankle below the hip is pushed out only to the fold limit, where the femur may point back up", () => {
    const hip = new THREE.Vector3(0, 0.4, 0), foot = footUnder(3, hip, new THREE.Vector3(0.03, 0.3, 0.01));
    expect(ankleOn(3, hip, foot).y).toBeCloseTo(0.3, 12);
    expect(ankleOn(3, hip, foot).distanceTo(hip)).toBeLessThan(foldReach(3, FOLD));
    keepUnfolded(3, hip, foot, new THREE.Vector3(1, 0, 0), UP, FOLD);
    const now = ankleOn(3, hip, foot).distanceTo(hip);
    expect(now).toBeCloseTo(foldReach(3, FOLD), 9);
    expect(hipCos(3, now)).toBeLessThan(0);
  });

  test("right under the hip goes out toward the given point", () => {
    // its ankle stands straight above it, 0.05 below the hip
    const hip = new THREE.Vector3(2, 0.3, -1), foot = new THREE.Vector3(2, 0.25 - ankleRise(6), -1), toward = new THREE.Vector3(5, 0, 3);
    expect(ankleOn(6, hip, foot).distanceTo(hip)).toBeCloseTo(0.05, 12);
    keepUnfolded(6, hip, foot, toward, UP, FOLD);
    expect(ankleOn(6, hip, foot).distanceTo(hip)).toBeCloseTo(foldReach(6, FOLD), 9);
    // (5, 3) lies along (3, 4) from the hip
    const gx = foot.x - hip.x, gz = foot.z - hip.z;
    expect(gx * 4 - gz * 3).toBeCloseTo(0, 12);
    expect(gx).toBeGreaterThan(0);
  });

  test("right under the hip with its ankle already standing far enough straight above it goes out by the tarsus's lean alone", () => {
    const hip = new THREE.Vector3(2, 0.3, -1), foot = new THREE.Vector3(2, 0.6, -1), toward = new THREE.Vector3(2, 0, 4);
    // with no outward direction the ankle stands straight above the foot, already beyond the limit
    expect(ankleOn(6, hip, foot).distanceTo(hip)).toBeGreaterThan(unfoldedReach(6, 1, FOLD));
    keepUnfolded(6, hip, foot, toward, UP, FOLD);
    // now the tarsus leans in from a foot out toward +z, so its ankle stands straight above the hip
    const ankle = ankleOn(6, hip, foot);
    expect(Math.hypot(ankle.x - hip.x, ankle.z - hip.z)).toBeLessThan(1e-12);
    expect(foot.x).toBe(2);
    expect(foot.z).toBeGreaterThan(-1);
  });
});

describe("over generated hips and feet", () => {
  test("every foot ends with its ankle on its own side no nearer than the limit, a pushed one exactly at it along its own bearing, and the rest in place", () => {
    const rnd = seededRandom(23);
    let pushedAbove = 0, pushedBelow = 0, across = 0, kept = 0;
    for (let k = 0; k < 3000; k++) {
      const i = Math.floor(rnd() * 14), fold = 0.05 + rnd() * 0.2;
      const hip = new THREE.Vector3(rnd() * 10 - 5, 0.2 + rnd() * 0.2, rnd() * 10 - 5);
      // feet within 0.65 of the hip along the ground, from well below it to well above
      const a = rnd() * 2 * Math.PI, r = 1e-3 + rnd() * 0.65;
      const foot = new THREE.Vector3(hip.x + Math.cos(a) * r, hip.y - 0.55 + rnd() * 0.9, hip.z + Math.sin(a) * r);
      const before = foot.clone(), ux = before.x - hip.x, uz = before.z - hip.z;
      // how far out along the foot's own bearing from the hip its ankle stands: below 0 is across the hip
      const side = (p: THREE.Vector3): number => ((p.x - hip.x) * ux + (p.z - hip.z) * uz) / Math.hypot(ux, uz);
      const was = ankleOn(i, hip, foot), above = was.y > hip.y, wasD = was.distanceTo(hip);
      // the limit: the fold limit, and for an ankle above the hip the femur at a right angle
      const short = wasD < foldReach(i, fold) - 1e-9 || (above && hipCos(i, wasD) < -1e-9);
      keepUnfolded(i, hip, foot, new THREE.Vector3(hip.x + 1, 0, hip.z), UP, fold);
      expect(foot.y).toBe(before.y);
      // straight out along its own bearing from the hip, along the ground, never in
      const gx = foot.x - hip.x, gz = foot.z - hip.z;
      expect(Math.abs(ux * gz - uz * gx) / Math.hypot(ux, uz)).toBeLessThan(1e-9);
      expect(Math.hypot(gx, gz)).toBeGreaterThanOrEqual(Math.hypot(ux, uz) - 1e-12);
      const now = ankleOn(i, hip, foot), nowD = now.distanceTo(hip);
      expect(side(now)).toBeGreaterThanOrEqual(-1e-12);
      if (!short && side(was) >= 0) {
        kept++;
        expect(foot.x).toBeCloseTo(before.x, 12);
        expect(foot.z).toBeCloseTo(before.z, 12);
        continue;
      }
      if (!short) {
        // far enough but across the hip: out to the foot's own side, the ankle at the limit there, or
        // straight over the hip where it already stands that far above it
        across++;
        const { a: fa, b: tb } = bones(i), up = was.y - hip.y;
        const limit = Math.max(foldReach(i, fold), above ? Math.sqrt(tb * tb - fa * fa) : 0);
        expect(nowD).toBeCloseTo(Math.max(limit, Math.abs(up)), 9);
        continue;
      }
      expect(nowD).toBeGreaterThanOrEqual(foldReach(i, fold) - 1e-9);
      if (above) {
        pushedAbove++;
        // at the farther of the two limits
        expect(hipCos(i, nowD)).toBeGreaterThanOrEqual(-1e-9);
        expect(Math.min(nowD - foldReach(i, fold), hipCos(i, nowD))).toBeCloseTo(0, 9);
      } else {
        pushedBelow++;
        expect(nowD).toBeCloseTo(foldReach(i, fold), 9);
      }
    }
    // every kind of foot was tried, not only one
    expect(pushedAbove).toBeGreaterThan(100);
    expect(pushedBelow).toBeGreaterThan(100);
    expect(across).toBeGreaterThan(50);
    expect(kept).toBeGreaterThan(100);
  });
});
