/**
 * Posing the meshes from the simulation: the back and belly plates and the bending flank tube from
 * the trunk's poses, and each leg from its hip to its foot as leg-pose.ts poses it, the knee held
 * high like a spider's, and on a steep leg bent the other way where it would dip into a stone.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import {
  BODY, BUG_SCALE, LEG, SEGMENTS, TARSUS_BONES, legScale, plateHalfLength, plateWidth, segS, segWidth,
} from "./dimensions.js";
import type { Leg } from "./gait.js";
import { footUp, hipOf, legReach, poseLegSmooth } from "./leg-pose.js";
import { CORE_NEIGHBOURS, CORE_RADIAL, CORE_RINGS, CORE_RING_ALONG, CORE_RING_S, type Model } from "./model.js";
import type { BugStats } from "./stats.js";
import { newPose, poseMatrix } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { held, lerp, setBone, setPoint, smoothstep } from "./util.js";

const _pose = newPose();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _s = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();
const _a = new THREE.Vector3(), _out = new THREE.Vector3(), _tipEnd = new THREE.Vector3(), _stand = new THREE.Vector3();
// the tarsus's joints, ankle to tip
const t0 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), t3 = new THREE.Vector3(), t4 = new THREE.Vector3();
const _tp = [t0, t1, t2, t3, t4], joint = (k: number): THREE.Vector3 => held(_tp[k], k, _tp.length);
/** Ring r's place on the spine and along the body (model.ts). */
const ringS = (r: number): number => held(CORE_RING_S[r], r, CORE_RINGS);
const ringAlong = (r: number): number => held(CORE_RING_ALONG[r], r, CORE_RINGS);
/** Precomputed superellipse unit ring offsets around the flank cross-section. */
const RING_CX = Float64Array.from({ length: CORE_RADIAL }, (_, k) => {
  const ca = Math.cos((k / CORE_RADIAL) * Math.PI * 2);
  return Math.sign(ca) * Math.pow(Math.abs(ca), 0.7);
});
const RING_CY = Float64Array.from({ length: CORE_RADIAL }, (_, k) => {
  const sa = Math.sin((k / CORE_RADIAL) * Math.PI * 2);
  return Math.sign(sa) * Math.pow(Math.abs(sa), 0.8);
});
/** How many rings at each end of the flank tube draw in to close it. */
export const CAP_RINGS = 3;
/**
 * The share of its width a flank ring keeps `fromEnd` rings in from the tube's nearer end: a quarter
 * circle from a hair's width at the end ring to full width CAP_RINGS in, so each end is a rounded tip.
 */
export function endCap(fromEnd: number): number {
  const t = Math.min(1, fromEnd / CAP_RINGS);
  return Math.max(0.02, Math.sqrt(1 - (1 - t) * (1 - t)));
}
/** The tarsus drawn: its five joints' corners each cut by two points, so the whip bends without an elbow. */
const _whip = Array.from({ length: TARSUS_BONES + 1 }, () => new THREE.Vector3());
const whip = (k: number): THREE.Vector3 => held(_whip[k], k, _whip.length);
/** How far along each of a corner's two bones its cut lies. */
const CORNER_CUT = 0.3;
/** The tarsus's radius at its ankle and at its last bone's base, before the leg's own scale. */
const TARSUS_R0 = 0.0072, TARSUS_R1 = 0.0026;

/** Pose the back plates, belly plates and flank tube. */
export function writeBody(model: Model, body: Body): void {
  const { tergites, sternites, core } = model;
  // eight back plates, each over its pair of segments, overlapping the next a little
  for (const [k, plate] of body.plateMats.entries()) {
    _m.makeTranslation(0, BODY.tergiteY, 0.01 * BUG_SCALE).multiply(_s.makeScale(plateWidth(k), BODY.tergiteHalfThick, plateHalfLength(k)));
    tergites.setMatrixAt(k, _m2.multiplyMatrices(plate, _m));
  }
  for (let i = 0; i < SEGMENTS; i++) {
    // within the flank's own width (0.82 of the segment's, and narrowing behind the last segment)
    const last = i === SEGMENTS - 1;
    _m.makeTranslation(0, BODY.sterniteY, last ? 0.05 * BUG_SCALE : 0).multiply(_s.makeScale(segWidth(i) * (last ? 0.45 : 0.6), BODY.sterniteHalfThick, (last ? 0.07 : 0.12) * BUG_SCALE));
    sternites.setMatrixAt(i, _m2.multiplyMatrices(body.segMat(i), _m));
  }
  tergites.instanceMatrix.needsUpdate = true;
  sternites.instanceMatrix.needsUpdate = true;

  const pos = core.geometry.getAttribute("position");
  const s0 = ringS(0), s1 = ringS(CORE_RINGS - 1);
  for (let r = 0; r < CORE_RINGS; r++) {
    // the membrane is drawn in a little at each joint
    const s = ringS(r), along = ringAlong(r);
    const pinch = 1 - 0.07 * Math.pow(Math.cos(Math.PI * along), 2) * smoothstep(segS(0) - 0.2 * BUG_SCALE, segS(0), s);
    const pose = body.trail.pose(s, _pose);
    poseMatrix(pose, _m3, _q);
    _right.set(1, 0, 0).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _c.set(pose.x, pose.y, pose.z);
    const front = smoothstep(s0, segS(0), s), back = smoothstep(segS(SEGMENTS - 1), s1, s);
    // the tube is closed: its two end rings draw in round a nose and a tail tip, so nothing sees into it
    const cap = endCap(Math.min(r, CORE_RINGS - 1 - r));
    const hw = 0.82 * segWidth(clamp(along, 0, SEGMENTS - 1)) * lerp(0.7, 1, front) * lerp(1, 0.45, back) * cap;
    const hh = BODY.coreHalfHeight * lerp(0.8, 1, front) * lerp(1, 0.55, back) * cap;
    const sx = hw * pinch, sy = hh * pinch;
    const rx = _right.x, ry = _right.y, rz = _right.z;
    const ux = _up.x, uy = _up.y, uz = _up.z;
    const bx = _c.x, by = _c.y, bz = _c.z;
    const baseIdx = r * CORE_RADIAL;
    for (let k = 0; k < CORE_RADIAL; k++) {
      const cx = held(RING_CX[k], k, CORE_RADIAL) * sx, cy = held(RING_CY[k], k, CORE_RADIAL) * sy;
      pos.setXYZ(baseIdx + k, bx + rx * cx + ux * cy, by + ry * cx + uy * cy, bz + rz * cx + uz * cy);
    }
  }
  pos.needsUpdate = true;
  writeCoreNormals(pos, core.geometry.getAttribute("normal"));
}

/**
 * The flank tube's normals from its own grid (model.ts's CORE_NEIGHBOURS): at each point the cross of
 * the way along the spine (the ring behind to the ring ahead, or to the point itself at an end) with
 * the way round the ring (the point before to the point after), so it faces outward as the tube's
 * triangles wind. This is the
 * smooth normal computeVertexNormals would average from the faces round the point, without its pass
 * over every triangle each frame, which cost more than the rest of the body's posing (board task
 * a77014ca).
 *
 * Args:
 *   pos (THREE.BufferAttribute | THREE.InterleavedBufferAttribute): the tube's positions, ring by ring.
 *   normal (THREE.BufferAttribute | THREE.InterleavedBufferAttribute): written, and flagged for upload.
 */
export function writeCoreNormals(
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, normal: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): void {
  const pArr = pos.array, pLen = pArr.length;
  for (let i = 0; i < CORE_NEIGHBOURS.length; i++) {
    const { behind, ahead, before, after } = held(CORE_NEIGHBOURS[i], i, CORE_NEIGHBOURS.length);
    const a3 = ahead * 3, b3 = behind * 3, f3 = after * 3, e3 = before * 3;
    const alx = held(pArr[a3], a3, pLen) - held(pArr[b3], b3, pLen);
    const aly = held(pArr[a3 + 1], a3 + 1, pLen) - held(pArr[b3 + 1], b3 + 1, pLen);
    const alz = held(pArr[a3 + 2], a3 + 2, pLen) - held(pArr[b3 + 2], b3 + 2, pLen);
    const rdx = held(pArr[f3], f3, pLen) - held(pArr[e3], e3, pLen);
    const rdy = held(pArr[f3 + 1], f3 + 1, pLen) - held(pArr[e3 + 1], e3 + 1, pLen);
    const rdz = held(pArr[f3 + 2], f3 + 2, pLen) - held(pArr[e3 + 2], e3 + 2, pLen);
    const nx = aly * rdz - alz * rdy, ny = alz * rdx - alx * rdz, nz = alx * rdy - aly * rdx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const inv = len > 0 ? 1 / len : 1;
    normal.setXYZ(i, nx * inv, ny * inv, nz * inv);
  }
  normal.needsUpdate = true;
}

/** Keep `to` within `max` of `from`, curling along `to - from` without stretching into a spike. */
function clampSpan(from: THREE.Vector3, to: THREE.Vector3, max: number): void {
  const len = _v.subVectors(to, from).length();
  if (len > max) to.copy(from).addScaledVector(_v, max / len);
}

/**
 * Pose every leg's coxa, femur, tibia, tarsus and joints by two-bone IK onto its foot (leg-pose.ts).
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
    const i = leg.i, ls = legScale(i), foot = leg.foot;
    _a.set(leg.side * segWidth(i) * 0.42, BODY.coxaY, 0).applyMatrix4(body.segMat(i));
    hipOf(body, i, leg.side, leg.hip);
    const up = body.stance(i), stand = footUp(leg.contact, up, _stand);
    const dist = poseLegSmooth(body, i, leg.hip, foot, up, stand, leg.bend, { knee: leg.knee, ankle: leg.ankle, out: _out, tipEnd: _tipEnd });
    const reach = legReach(i), ankle = leg.ankle;
    stats.maxStretch = Math.max(stats.maxStretch, dist / reach);
    stats.legFrames++;
    // one for a leg whose ankle the tarsus puts past femur plus tibia, none at or within it
    stats.stretchOver += Math.max(0, Math.sign(dist - reach));
    setBone(coxa, idx, _a, leg.hip, 0.016 * BUG_SCALE * ls);
    setBone(femur, idx, leg.hip, leg.knee, 0.0115 * BUG_SCALE * ls);
    setBone(tibia, idx, leg.knee, ankle, 0.0095 * BUG_SCALE * ls);
    // the long, whip-like tarsus: bowed out from the ankle down to its foothold, then lying on along
    // the surface beyond it with the tip curling up, capped to physical tip length beside obstacles
    const tip = LEG.tip * ls, tipMax = tip * 0.85;
    t0.copy(ankle);
    t1.lerpVectors(ankle, _tipEnd, 0.5).addScaledVector(_out, 0.05 * BUG_SCALE * ls);
    t2.copy(_tipEnd);
    t3.copy(foot).addScaledVector(_out, tip * 0.55);
    t4.copy(foot).addScaledVector(_out, tip).addScaledVector(stand, 0.03 * BUG_SCALE * ls);
    t3.addScaledVector(stand, body.liftOver(t3, stand, reach, 0.008 * BUG_SCALE));
    clampSpan(foot, t3, tipMax);
    t4.addScaledVector(stand, body.liftOver(t4, stand, reach, 0.028 * BUG_SCALE));
    clampSpan(t3, t4, tipMax);
    // ankle, then each of the three corners cut by a point on the bone into it and one on the bone out
    // of it, then the tip: every drawn point lies on the joints' own line, so none dips under it
    whip(0).copy(t0);
    for (let c = 1; c <= 3; c++) {
      whip(2 * c - 1).lerpVectors(joint(c), joint(c - 1), CORNER_CUT);
      whip(2 * c).lerpVectors(joint(c), joint(c + 1), CORNER_CUT);
    }
    whip(TARSUS_BONES).copy(t4);
    for (let k = 0; k < TARSUS_BONES; k++) {
      setBone(tarsus, idx * TARSUS_BONES + k, whip(k), whip(k + 1), lerp(TARSUS_R0, TARSUS_R1, k / (TARSUS_BONES - 1)) * BUG_SCALE * ls);
    }
    setPoint(joints, idx * 2, leg.knee, 0.0125 * BUG_SCALE * ls);
    setPoint(joints, idx * 2 + 1, ankle, 0.0095 * BUG_SCALE * ls);
  });
  for (const m of [coxa, femur, tibia, tarsus, joints]) m.instanceMatrix.needsUpdate = true;
}
