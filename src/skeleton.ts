/**
 * Posing the meshes from the simulation: the back and belly plates and the bending flank tube from
 * the trunk's poses, and each leg from its hip to its foot as leg-pose.ts poses it, the knee held
 * high like a spider's, and on a steep leg bent the other way where it would dip into a stone.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import {
  BODY, LEG, PLATES, SEGMENTS, TARSUS_BONES, legScale, plateHalfLength, plateWidth, segS, segWidth,
} from "./dimensions.js";
import type { Leg } from "./gait.js";
import { UP, hipOf, poseLeg } from "./leg-pose.js";
import { CORE_RADIAL, CORE_RINGS, CORE_RING_ALONG, CORE_RING_S, type Model } from "./model.js";
import type { BugStats } from "./stats.js";
import { newPose, poseMatrix } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { at, lerp, setBone, setPoint, smoothstep } from "./util.js";

const _pose = newPose();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _s = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();
const _a = new THREE.Vector3(), _out = new THREE.Vector3(), _tipEnd = new THREE.Vector3();
// the tarsus's joints, ankle to tip
const t0 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), t3 = new THREE.Vector3(), t4 = new THREE.Vector3();
const _tp = [t0, t1, t2, t3, t4];
const _along = new THREE.Vector3(), _round = new THREE.Vector3();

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

  const pos = core.geometry.getAttribute("position");
  const s0 = at(CORE_RING_S, 0), s1 = at(CORE_RING_S, CORE_RINGS - 1);
  for (let r = 0; r < CORE_RINGS; r++) {
    // the ring's place on the spine and along the body (model.ts); the membrane is drawn in a little at each joint
    const s = at(CORE_RING_S, r), along = at(CORE_RING_ALONG, r);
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
    }
  }
  pos.needsUpdate = true;
  writeCoreNormals(pos, core.geometry.getAttribute("normal"));
}

/**
 * The flank tube's normals from its own grid: at each point the cross of the way along the spine (the
 * ring behind to the ring ahead, or to the point itself at an end) with the way round the ring (the
 * point before to the point after), so it faces outward as the tube's triangles wind. This is the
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
  for (let r = 0; r < CORE_RINGS; r++) {
    const behind = Math.max(r - 1, 0) * CORE_RADIAL, ahead = Math.min(r + 1, CORE_RINGS - 1) * CORE_RADIAL;
    for (let k = 0; k < CORE_RADIAL; k++) {
      const before = r * CORE_RADIAL + (k + CORE_RADIAL - 1) % CORE_RADIAL, after = r * CORE_RADIAL + (k + 1) % CORE_RADIAL;
      _along.fromBufferAttribute(pos, ahead + k).sub(_v.fromBufferAttribute(pos, behind + k));
      _round.fromBufferAttribute(pos, after).sub(_v.fromBufferAttribute(pos, before));
      _v.crossVectors(_along, _round).normalize();
      normal.setXYZ(r * CORE_RADIAL + k, _v.x, _v.y, _v.z);
    }
  }
  normal.needsUpdate = true;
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
    const dist = poseLeg(body, i, leg.hip, foot, { knee: leg.knee, ankle: leg.ankle, out: _out, tipEnd: _tipEnd });
    const reach = (LEG.femur + LEG.tibia) * ls, ankle = leg.ankle;
    stats.maxStretch = Math.max(stats.maxStretch, dist / reach);
    stats.legFrames++;
    // one for a leg whose ankle the tarsus puts past femur plus tibia, none at or within it
    stats.stretchOver += Math.max(0, Math.sign(dist - reach));
    setBone(coxa, idx, _a, leg.hip, 0.02 * ls);
    setBone(femur, idx, leg.hip, leg.knee, 0.0115 * ls);
    setBone(tibia, idx, leg.knee, ankle, 0.0095 * ls);
    // the long, whip-like tarsus: bowed out from the ankle down to its foothold, then lying on along
    // the ground beyond it with the tip curling up
    const tip = LEG.tip * ls;
    t0.copy(ankle);
    t1.lerpVectors(ankle, _tipEnd, 0.5).addScaledVector(_out, 0.05 * ls);
    t2.copy(_tipEnd);
    t3.copy(foot).addScaledVector(_out, tip * 0.55);
    t4.copy(foot).addScaledVector(_out, tip).addScaledVector(UP, 0.03 * ls);
    t3.y = Math.max(t3.y, body.ground.surface(t3.x, t3.z) + 0.008);
    t4.y = Math.max(t4.y, body.ground.surface(t4.x, t4.z) + 0.028);
    for (let k = 0; k < TARSUS_BONES; k++) {
      setBone(tarsus, idx * TARSUS_BONES + k, at(_tp, k), at(_tp, k + 1), (0.0075 - 0.0012 * k) * ls);
    }
    setPoint(joints, idx * 2, leg.knee, 0.0125 * ls);
    setPoint(joints, idx * 2 + 1, ankle, 0.0095 * ls);
  });
  for (const m of [coxa, femur, tibia, tarsus, joints]) m.instanceMatrix.needsUpdate = true;
}
