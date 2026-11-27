// The house centipede's two pairs of feelers: the antennae, longer than the body and never still
// (each sweeps and flicks, and a wave runs out along it to the tip, faster when the animal stops to
// feel about), and the ultimate legs, trailing far behind it like a second pair of antennae. Both
// are chains of thin articles posed every frame, kept off the ground and the rocks.
import * as THREE from "three";
import { ANTENNA_ARTICLES, BODY, SEGMENTS, ULTIMATE_ARTICLES, segWidth } from "./model.js";
import { rockTopAt } from "./rocks.js";
import { clamp, setBone, smoothstep } from "./util.js";

const ANT_BASE = 0.13, ANT_TAPER = 0.985, ANT_THICK = 0.0135;
const ULT_BASE = 0.155, ULT_TAPER = 0.99, ULT_THICK = 0.012;
const NEAR = 6;                     // rocks further than this from the head or tail are ignored
const POINT_EVERY = 4;              // every 4th article's end is kept as a touch point
export const ANTENNA_POINTS = 2 * ANTENNA_ARTICLES / POINT_EVERY;

// Lift a point to clear the ground and any of `rocks`.
function clear(ground, rocks, p, gap) {
  const g = ground.surface(p.x, p.z) + gap;
  if (p.y < g) p.y = g;
  for (const r of rocks) {
    const top = rockTopAt(r, p.x, p.z) + gap;
    if (p.y < top) p.y = top;
  }
}

function nearRocks(rocks, x, z, out) {
  out.length = 0;
  for (const r of rocks) if (Math.hypot(r.x - x, r.z - z) - r.r < NEAR) out.push(r);
  return out;
}

export function writeAntennae(bug) {
  const ant = bug.m.antennae, hp = bug.headPose, t = bug.t;
  const v = bug.steer.v;
  // stopped, the antennae work hard, sweeping wide and tapping; at a run they stream back a little
  const busy = 1 + 0.9 * (1 - smoothstep(0.1, 0.6, v));
  const stream = smoothstep(1.5, 3.5, v);
  const rocks = nearRocks(bug.rocks, hp.x, hp.z, _rocks);
  let near = null, nearD = 1.8;
  for (const r of rocks) {
    const d = Math.hypot(r.x - hp.x, r.z - hp.z) - r.r;
    if (d < nearD) { nearD = d; near = r; }
  }
  const rear = bug.trail.rear;
  [-1, 1].forEach((side, sIdx) => {
    let yaw = side * (0.45 + 0.15 * stream) + 0.4 * Math.sin(t * 2.4 * busy + side * 1.7)
      + 0.18 * Math.sin(t * 5.1 * busy + 2 * side) + 0.07 * Math.sin(t * 11 * busy + side);
    if (near) {
      // feel toward a rock close ahead on its side
      const rel = Math.atan2(near.x - hp.x, near.z - hp.z) - hp.yaw;
      const relW = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (relW * side > -0.2) yaw += clamp(relW - yaw, -0.6, 0.6) * (1 - nearD / 1.8);
    }
    yaw += side * 0.3 * rear;
    let pitch = 0.3 + 0.18 * Math.sin(t * 3.0 * busy + side) + 0.08 * Math.sin(t * 7.3 * busy + side * 0.5)
      + 0.5 * rear - 0.12 * stream;
    _p.set(side * 0.07, 0.06, 0.2).applyMatrix4(bug.headMat);
    for (let k = 0; k < ANTENNA_ARTICLES; k++) {
      const len = ANT_BASE * Math.pow(ANT_TAPER, k);
      _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(bug.headQuat);
      _n.copy(_p).addScaledVector(_d, len);
      clear(bug.ground, rocks, _n, 0.01);
      setBone(ant, sIdx * ANTENNA_ARTICLES + k, _p, _n, ANT_THICK * Math.pow(0.962, k));
      if (k % POINT_EVERY === POINT_EVERY - 1) bug.antennaPoints[(sIdx * ANTENNA_ARTICLES + k - POINT_EVERY + 1) / POINT_EVERY].copy(_n);
      _p.copy(_n);
      // a wave travels out along the antenna, larger toward the tip
      const reach = 0.3 + k / ANTENNA_ARTICLES;
      yaw += side * 0.006 + 0.07 * reach * Math.sin(t * 5.2 * busy - k * 0.33 + side * 1.3);
      pitch -= 0.016 + 0.045 * reach * Math.sin(t * 4.1 * busy - k * 0.29 + side * 2.1);
    }
    bug.antennaTips[sIdx].copy(_p);
  });
  ant.instanceMatrix.needsUpdate = true;
}

export function writeUltimate(bug) {
  const ult = bug.m.ultimate, t = bug.t, M = bug.segMats[SEGMENTS - 1], q = bug.segQuats[SEGMENTS - 1];
  const tail = bug.segPoses[SEGMENTS - 1];
  const rocks = nearRocks(bug.rocks, tail.x, tail.z, _rocks);
  const rear = bug.trail.rear;
  [-1, 1].forEach((side, sIdx) => {
    // held out behind, a little apart and off the ground; raised and spread in the threat posture
    let yaw = side * (0.3 + 0.25 * rear + 0.05 * Math.sin(t * 1.3 + side));
    let pitch = 0.16 + 0.35 * rear + 0.04 * Math.sin(t * 1.7 + side);
    _p.set(side * segWidth(SEGMENTS - 1) * 0.55, BODY.hipY, -0.06).applyMatrix4(M);
    for (let k = 0; k < ULTIMATE_ARTICLES; k++) {
      const len = ULT_BASE * Math.pow(ULT_TAPER, k);
      _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(q);
      _n.copy(_p).addScaledVector(_d, len);
      clear(bug.ground, rocks, _n, 0.012);
      setBone(ult, sIdx * ULTIMATE_ARTICLES + k, _p, _n, ULT_THICK * Math.pow(0.95, k));
      _p.copy(_n);
      yaw += side * 0.004 + 0.03 * Math.sin(t * 2.2 - k * 0.25 + side);
      pitch -= 0.011 - 0.02 * Math.sin(t * 1.8 - k * 0.2 + side);
    }
  });
  ult.instanceMatrix.needsUpdate = true;
}

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
const _rocks = [];
