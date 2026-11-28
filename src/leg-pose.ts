/**
 * A walking leg's pose from its hip to its foothold, the one geometry both the drawing (skeleton.ts)
 * and the choice of where a foot comes down (gait.ts) use: the hip on its segment, the tarsus sloping
 * down and out to the claw, femur and tibia by two-bone inverse kinematics with the knee held high
 * like a spider's, and whether any of the leg dips into soil, stone or a boulder.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { BODY, LEG, legScale, segWidth } from "./dimensions.js";
import { clamp } from "./overlay/CursorState.js";

export const UP = new THREE.Vector3(0, 1, 0);
/**
 * The tarsus runs from the ankle down and out to the foothold at this slope (outward per unit up);
 * its share of height and of horizontal reach follow from it.
 */
export const TARSUS_SLOPE = 0.9;
/** The tarsus's lower end sits this far above the claw's foothold and this far out beyond it. */
const CLAW_LIFT = 0.02, CLAW_OUT = 0.006;
const TARSUS_UP = 1 / Math.hypot(TARSUS_SLOPE, 1), TARSUS_IN = TARSUS_SLOPE / Math.hypot(TARSUS_SLOPE, 1);

/** How far above its foothold placeTarsus puts leg i's ankle. */
export const ankleRise = (i: number): number => CLAW_LIFT + TARSUS_UP * LEG.tarsus * legScale(i);

/** How far in from its foothold toward the hip, along the ground, placeTarsus puts leg i's ankle. */
export const ankleInboard = (i: number): number => TARSUS_IN * LEG.tarsus * legScale(i) - CLAW_OUT;
/**
 * How strongly the knee is pulled up against out, tried in turn until the leg clears the ground. The
 * knee lies in the leg's upright plane, so a pull only chooses which side of hip-to-ankle it bends
 * to: up and out for any leg but a steep one, and for a leg rising at less than atan(1 / 1.2) from
 * upright, out and down unless that dips into the ground, when the stronger pull bends it up and in,
 * provided the leg leans more than atan(1 / 5) from upright.
 */
const KNEE_UP = [1.2, 5] as const;
/** Where along femur and tibia a leg is tested against the ground: every point measure.ts holds out of it, and the femur's middle. */
const ALONG = [0.35, 0.5, 0.7, 1] as const;

/** Where a pose is written: the knee and ankle, and the tarsus's outward direction and lower end for drawing it. */
export interface LegPose {
  readonly knee: THREE.Vector3;
  readonly ankle: THREE.Vector3;
  readonly out: THREE.Vector3;
  readonly tipEnd: THREE.Vector3;
}

const _lv = new THREE.Vector3(), _d = new THREE.Vector3(), _pole = new THREE.Vector3();

/**
 * Where leg (i, side)'s hip is, on its segment as the body now lies.
 *
 * Args:
 *   body (Body): the trunk's poses.
 *   i (number): the segment.
 *   side (number): -1 left, 1 right.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
export function hipOf(body: Body, i: number, side: number, out: THREE.Vector3): THREE.Vector3 {
  return hipOn(body.segMat(i), i, side, out);
}

/**
 * Where leg (i, side)'s hip is on segment i posed by a matrix: as it lies now (hipOf), or where it
 * will lie farther along its path.
 *
 * Args:
 *   segMat (THREE.Matrix4): the segment's pose.
 *   i (number): the segment.
 *   side (number): -1 left, 1 right.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
export function hipOn(segMat: THREE.Matrix4, i: number, side: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * segWidth(i) * 0.9, BODY.hipY, 0).applyMatrix4(segMat);
}

/** Whether the femur (hip to knee) or tibia (knee to ankle) dips into soil, stone or a boulder anywhere it is tested. */
export function legInside(body: Body, hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): boolean {
  return ALONG.some(f => body.under(_lv.lerpVectors(hip, knee, f)) || body.under(_lv.lerpVectors(knee, ankle, f)));
}

/**
 * Place leg i's tarsus on a foothold: its outward direction from the hip, its lower end just above
 * the claw, and the ankle where the tarsus sloping up and in from there puts it.
 *
 * Args:
 *   i (number): the segment, which sets the tarsus's length.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foothold.
 *   pose (LegPose): its out, tipEnd and ankle written.
 */
export function placeTarsus(i: number, hip: THREE.Vector3, foot: THREE.Vector3, pose: LegPose): void {
  const { ankle, out, tipEnd } = pose;
  out.set(foot.x - hip.x, 0, foot.z - hip.z).normalize();
  tipEnd.copy(foot).addScaledVector(UP, CLAW_LIFT).addScaledVector(out, CLAW_OUT);
  // the tarsus slopes down and outward to the claw, so the ankle sits above and inboard of the foot
  ankle.copy(foot).addScaledVector(UP, ankleRise(i)).addScaledVector(out, -ankleInboard(i));
}

/**
 * Pose leg i from its hip onto a foothold: the tarsus placed (placeTarsus), then the knee by two-bone
 * IK, held high over the body, and on a steep leg bent the other way where that would put femur or
 * tibia into the ground (KNEE_UP); an ankle past femur plus tibia is drawn in to their reach.
 *
 * Args:
 *   body (Body): the ground and boulders the leg is kept out of.
 *   i (number): the segment, which sets the leg's size.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foothold.
 *   pose (LegPose): written.
 *
 * Returns:
 *   number: how far the tarsus put the ankle from the hip, before any drawing in, to compare with
 *     femur plus tibia.
 */
export function poseLeg(body: Body, i: number, hip: THREE.Vector3, foot: THREE.Vector3, pose: LegPose): number {
  const ls = legScale(i), { knee, ankle, out } = pose;
  placeTarsus(i, hip, foot, pose);
  const a = LEG.femur * ls, b = LEG.tibia * ls;
  _d.subVectors(ankle, hip);
  const dist = _d.length();
  const dc = clamp(dist, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  _d.divideScalar(dist);
  const cosA = (a * a + dc * dc - b * b) / (2 * a * dc);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // knees high over the body, a spider's stance; where a steep leg's knee would put the femur or tibia
  // into a stone or boulder, it is bent the other way (KNEE_UP)
  for (const upward of KNEE_UP) {
    _pole.copy(UP).multiplyScalar(upward).add(out);
    _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
    knee.copy(hip).addScaledVector(_d, a * cosA).addScaledVector(_pole, a * sinA);
    if (!legInside(body, hip, knee, ankle)) break;
  }
  // an ankle past femur plus tibia is drawn in to their reach
  ankle.copy(hip).addScaledVector(_d, Math.min(dist, a + b));
  return dist;
}
