/**
 * Posing the meshes from the simulation: the back and belly plates and the bending flank tube from
 * the trunk's poses, and each leg by two-bone inverse kinematics from its hip to its planted foot,
 * the knee held high like a spider's and lifted higher where it would dip into a stone.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import {
  BODY, LEG, PLATES, SEGMENTS, TAIL_S, TARSUS_BONES, legScale, plateHalfLength, plateWidth, segS, segWidth,
} from "./dimensions.js";
import { TARSUS_SLOPE, UP, type Leg } from "./gait.js";
import { CORE_RADIAL, CORE_RINGS, type Model } from "./model.js";
import type { BugStats } from "./stats.js";
import { newPose, poseMatrix } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { at, lerp, setBone, setPoint, smoothstep } from "./util.js";

const KNEE_UP = [1.2, 2.5, 5] as const;   // how far up the knee bends, tried in turn until the leg clears the ground

const _pose = newPose();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _s = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();
const _a = new THREE.Vector3(), _out = new THREE.Vector3(), _tipEnd = new THREE.Vector3(), _dirT = new THREE.Vector3();
const _ankle = new THREE.Vector3(), _d = new THREE.Vector3(), _pole = new THREE.Vector3(), _lv = new THREE.Vector3();
// the tarsus's joints, ankle to tip
const t0 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), t3 = new THREE.Vector3(), t4 = new THREE.Vector3();
const _tp = [t0, t1, t2, t3, t4];

/** Pose the back plates, belly plates and flank tube. */
export function writeBody(model: Model, body: Body): void {
  const { tergites, sternites, core } = model;
  // eight back plates, each over its pair of segments, overlapping the next a little
  for (let k = 0; k < PLATES; k++) {
    _m.makeTranslation(0, BODY.tergiteY, 0.01).multiply(_s.makeScale(plateWidth(k), BODY.tergiteHalfThick, plateHalfLength(k)));
    tergites.setMatrixAt(k, _m2.multiplyMatrices(at(body.plateMats, k), _m));
  }
  for (let i = 0; i < SEGMENTS; i++) {
    _m.makeTranslation(0, BODY.sterniteY, 0).multiply(_s.makeScale(segWidth(i) * 0.7, BODY.sterniteHalfThick, 0.12));
    sternites.setMatrixAt(i, _m2.multiplyMatrices(body.segMat(i), _m));
  }
  tergites.instanceMatrix.needsUpdate = true;
  sternites.instanceMatrix.needsUpdate = true;

  const pos = core.geometry.getAttribute("position"), uv = core.geometry.getAttribute("uv");
  const s0 = -0.1, s1 = TAIL_S + 0.02;
  const pitch = segS(1) - segS(0);
  for (let r = 0; r < CORE_RINGS; r++) {
    const s = lerp(s0, s1, r / (CORE_RINGS - 1));
    // one texture tile per segment, centred on it; the membrane is drawn in a little at each joint
    const along = (s - segS(0)) / pitch;
    const pinch = 1 - 0.07 * Math.pow(Math.cos(Math.PI * along), 2) * smoothstep(segS(0) - 0.2, segS(0), s);
    const pose = body.trail.pose(s, _pose);
    poseMatrix(pose, _m3, _q);
    _right.set(1, 0, 0).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _c.set(pose.x, pose.y, pose.z);
    const front = smoothstep(s0, segS(0), s), back = smoothstep(segS(SEGMENTS - 1), s1, s);
    const hw = 0.82 * segWidth(clamp(along, 0, SEGMENTS - 1)) * lerp(0.7, 1, front) * lerp(1, 0.45, back);
    const hh = BODY.coreHalfHeight * lerp(0.8, 1, front) * lerp(1, 0.55, back);
    for (let k = 0; k < CORE_RADIAL; k++) {
      const a = (k / CORE_RADIAL) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const cx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.7) * hw * pinch, cy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.8) * hh * pinch;
      _v.copy(_c).addScaledVector(_right, cx).addScaledVector(_up, cy);
      pos.setXYZ(r * CORE_RADIAL + k, _v.x, _v.y, _v.z);
      uv.setXY(r * CORE_RADIAL + k, k / CORE_RADIAL, along);
    }
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  core.geometry.computeVertexNormals();
}

/** Whether the femur (hip to knee) or tibia (knee to ankle) dips into soil, stone or a boulder. */
export function legInside(body: Body, hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): boolean {
  for (const f of [0.5, 1]) {
    if (body.under(_lv.lerpVectors(hip, knee, f))) return true;
    if (body.under(_lv.lerpVectors(knee, ankle, f * 0.7))) return true;
  }
  return false;
}

/**
 * Pose every leg's coxa, femur, tibia, tarsus and joints by two-bone IK onto its foot.
 *
 * Args:
 *   model (Model): the meshes.
 *   body (Body): the trunk's poses and the ground.
 *   legs (readonly Leg[]): the legs; each one's hip, knee and ankle are written.
 *   stats (BugStats): where stretch is measured.
 */
export function writeLegs(model: Model, body: Body, legs: readonly Leg[], stats: BugStats): void {
  const { coxa, femur, tibia, tarsus, joints } = model;
  legs.forEach((leg, idx) => {
    const i = leg.i, ls = legScale(i), w = segWidth(i), M = body.segMat(i);
    _a.set(leg.side * w * 0.42, BODY.coxaY, 0).applyMatrix4(M);
    leg.hip.set(leg.side * w * 0.9, BODY.hipY, 0).applyMatrix4(M);
    const foot = leg.foot;
    _out.set(foot.x - leg.hip.x, 0, foot.z - leg.hip.z).normalize();
    _tipEnd.copy(foot).addScaledVector(UP, 0.02).addScaledVector(_out, 0.006);
    // the tarsus slopes down and outward to the claw, so the ankle sits inboard of the foot
    _dirT.copy(_out).multiplyScalar(-TARSUS_SLOPE).add(UP).normalize();
    _ankle.copy(_tipEnd).addScaledVector(_dirT, LEG.tarsus * ls);
    const a = LEG.femur * ls, b = LEG.tibia * ls;
    _d.subVectors(_ankle, leg.hip);
    const dist = _d.length();
    stats.maxStretch = Math.max(stats.maxStretch, dist / (a + b));
    stats.legFrames++;
    if (dist > a + b) stats.stretchOver++;
    const dc = clamp(dist, Math.abs(a - b) + 1e-3, a + b - 1e-3);
    _d.divideScalar(dist);
    const cosA = (a * a + dc * dc - b * b) / (2 * a * dc);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    // knees high over the body, a spider's stance; where that would still put the femur or tibia into
    // a stone or boulder the leg is reaching over, the knee is lifted higher yet
    for (const upward of KNEE_UP) {
      _pole.copy(UP).multiplyScalar(upward).add(_out);
      _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
      leg.knee.copy(leg.hip).addScaledVector(_d, a * cosA).addScaledVector(_pole, a * sinA);
      if (!legInside(body, leg.hip, leg.knee, _ankle)) break;
    }
    if (dist > a + b) _ankle.copy(leg.hip).addScaledVector(_d, a + b);
    leg.ankle.copy(_ankle);
    setBone(coxa, idx, _a, leg.hip, 0.02 * ls);
    setBone(femur, idx, leg.hip, leg.knee, 0.0115 * ls);
    setBone(tibia, idx, leg.knee, _ankle, 0.0095 * ls);
    // the long, whip-like tarsus: bowed out from the ankle down to its foothold, then lying on along
    // the ground beyond it with the tip curling up
    const tip = LEG.tip * ls;
    t0.copy(_ankle);
    t1.lerpVectors(_ankle, _tipEnd, 0.5).addScaledVector(_out, 0.05 * ls);
    t2.copy(_tipEnd);
    t3.copy(foot).addScaledVector(_out, tip * 0.55);
    t4.copy(foot).addScaledVector(_out, tip).addScaledVector(UP, 0.03 * ls);
    t3.y = Math.max(t3.y, body.ground.surface(t3.x, t3.z) + 0.008);
    t4.y = Math.max(t4.y, body.ground.surface(t4.x, t4.z) + 0.028);
    for (let k = 0; k < TARSUS_BONES; k++) {
      setBone(tarsus, idx * TARSUS_BONES + k, at(_tp, k), at(_tp, k + 1), (0.0075 - 0.0012 * k) * ls);
    }
    setPoint(joints, idx * 2, leg.knee, 0.0125 * ls);
    setPoint(joints, idx * 2 + 1, _ankle, 0.0095 * ls);
  });
  for (const m of [coxa, femur, tibia, tarsus, joints]) m.instanceMatrix.needsUpdate = true;
}
