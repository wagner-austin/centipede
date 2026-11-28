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
 * The least distance from its hip at which leg i's ankle may stand `up` above the hip: `fold` of the
 * way from fully folded (femur minus tibia) to straight, and, for an ankle above the hip, no nearer
 * than puts the femur at a right angle to the hip-to-ankle line. The tibia is the longer bone, so an
 * ankle nearer than that, sqrt(tibia^2 - femur^2) by the law of cosines, has the femur pointing back
 * away from it, which for an ankle above the hip is down toward the ground, whichever way the knee
 * turns about that line (board task 94125c22).
 *
 * Args:
 *   i (number): the segment, which sets the leg's size.
 *   up (number): how far the ankle stands above the hip.
 *   fold (number): the least share of the way from folded to straight the leg may be.
 *
 * Returns:
 *   number: the distance.
 */
export function unfoldedReach(i: number, up: number, fold: number): number {
  const ls = legScale(i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
  // the right angle binds only an ankle above the hip, whose sign is 1; level or below, it is no limit
  return Math.max(folded + fold * (a + b - folded), Math.sign(up) * Math.sqrt(b * b - a * a));
}

/**
 * Push a foot that would put leg i's ankle nearer its hip than unfoldedReach allows, or across the hip
 * from the foot, straight out from the hip, along the ground, until the ankle stands on the foot's side
 * that far from the hip, or straight over the hip where that is already far enough. A swing from a lift
 * point to a landing spot on the far side of the hip, as a sharp turn sets one, carries its foot that
 * close early in the swing, still low, with the ankle almost straight over the hip (board task
 * 94125c22). The ankle stands where placeTarsus puts it, ankleRise above the foot and ankleInboard in
 * toward the hip, so the foot's distance from the hip fixes the ankle's. A foot right under the hip has
 * no outward direction, so it goes out toward the given point; a foot already far enough out keeps its
 * place, rewritten to within rounding.
 *
 * Args:
 *   i (number): the segment, which sets the leg's size.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foot, its x and z moved.
 *   toward (THREE.Vector3): which way out a foot right under the hip goes: toward this point.
 *   fold (number): the least share of the way from folded to straight the leg may be.
 */
export function keepUnfolded(i: number, hip: THREE.Vector3, foot: THREE.Vector3, toward: THREE.Vector3, fold: number): void {
  const up = foot.y + ankleRise(i) - hip.y, least = unfoldedReach(i, up, fold);
  let hx = foot.x - hip.x, hz = foot.z - hip.z;
  const r = Math.hypot(hx, hz);
  // how far out along the ground the foot must lie for its ankle to stand `least` from the hip; an
  // ankle standing at least that far straight above the hip needs only the tarsus's own lean out
  const out = ankleInboard(i) + Math.sqrt(Math.max(0, least * least - up * up));
  if (r === 0) { hx = toward.x - hip.x; hz = toward.z - hip.z; }
  // a foot already that far out keeps its distance, so stays where it is
  const keep = Math.max(r, out) / Math.hypot(hx, hz);
  foot.x = hip.x + hx * keep;
  foot.z = hip.z + hz * keep;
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
