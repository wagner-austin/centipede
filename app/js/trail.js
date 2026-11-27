// The head's path. Every body segment rides this path a fixed arc length behind the head,
// which is how a real centipede's body follows its head ("follow the leader"). The height comes
// from the ground's body surface, which rises smoothly over stones, so the body drapes over them.
import * as THREE from "three";
import { BODY_H } from "./model.js";
import { smoothstep } from "./util.js";

const STEP = 0.03;
const MAX_POINTS = 460;
// The threat posture curls the front of the body up off the ground: the bend starts REAR_PIVOT back
// along the body and steepens toward the head, which ends REAR_ANGLE above level (the front half of
// the body in the air). The body bends rather than stretches: each raised segment keeps its arc
// length, so the raised part draws back over the path.
export const REAR_PIVOT = 2.1;
export const REAR_ANGLE = 1.35;
const REAR_SAMPLES = 64;

export class Trail {
  constructor(x, z, heading, ground) {
    this.ground = ground;
    this.rear = 0;          // 0..1: how far into the defensive posture
    this.head = { x, z };
    this.heading = heading;
    this.pts = [];
    for (let k = 1; k <= MAX_POINTS; k++) {
      this.pts.push({ x: x - Math.sin(heading) * k * STEP, z: z - Math.cos(heading) * k * STEP });
    }
    this.cum = new Float64Array(MAX_POINTS);
    this.undA = 0;          // lateral undulation amplitude (grows with speed)
    this.undPhase = 0;
    // the curl, tabulated from the head (index 0) back to the pivot: path arc length, height, angle
    this.curl = { rear: -1, along: new Float64Array(REAR_SAMPLES + 1), lift: new Float64Array(REAR_SAMPLES + 1),
      angle: new Float64Array(REAR_SAMPLES + 1) };
    this.recompute();
  }

  // Rebuild the curl table when the posture has changed: integrate from the pivot toward the head,
  // each step of body length going cos(angle) along the path and sin(angle) up.
  curlTable() {
    const c = this.curl;
    if (c.rear === this.rear) return c;
    c.rear = this.rear;
    const r = this.rear * this.rear * (3 - 2 * this.rear);
    const ds = REAR_PIVOT / REAR_SAMPLES;
    const angleAt = s => r * REAR_ANGLE * smoothstep(0, 1, 1 - s / REAR_PIVOT);
    c.along[REAR_SAMPLES] = REAR_PIVOT; c.lift[REAR_SAMPLES] = 0; c.angle[REAR_SAMPLES] = 0;
    for (let k = REAR_SAMPLES - 1; k >= 0; k--) {
      const a = angleAt((k + 0.5) * ds);
      c.along[k] = c.along[k + 1] - Math.cos(a) * ds;
      c.lift[k] = c.lift[k + 1] + Math.sin(a) * ds;
      c.angle[k] = angleAt(k * ds);
    }
    return c;
  }

  // Where body arc length s sits in the curl: the path arc length under it, its height above the
  // ground and its nose-up angle. Behind the pivot, or standing, the body lies on its path.
  curlAt(s, out) {
    if (this.rear <= 0 || s >= REAR_PIVOT) { out.along = s; out.lift = 0; out.angle = 0; return out; }
    const c = this.curlTable();
    if (s <= 0) {
      // ahead of the head (sampling for the head's own tangent): straight on along the last angle
      out.angle = c.angle[0];
      out.along = c.along[0] + s * Math.cos(out.angle);
      out.lift = c.lift[0] - s * Math.sin(out.angle);
      return out;
    }
    const f = (s / REAR_PIVOT) * REAR_SAMPLES, k = Math.min(Math.floor(f), REAR_SAMPLES - 1), w = f - k;
    out.along = c.along[k] + (c.along[k + 1] - c.along[k]) * w;
    out.lift = c.lift[k] + (c.lift[k + 1] - c.lift[k]) * w;
    out.angle = c.angle[k] + (c.angle[k + 1] - c.angle[k]) * w;
    return out;
  }

  // Move the head; lay down evenly spaced points behind it.
  advance(nx, nz) {
    this.head.x = nx; this.head.z = nz;
    let first = this.pts[0];
    let d = Math.hypot(nx - first.x, nz - first.z);
    while (d > STEP) {
      const f = STEP / d;
      first = { x: first.x + (nx - first.x) * f, z: first.z + (nz - first.z) * f };
      this.pts.unshift(first);
      d -= STEP;
    }
    if (this.pts.length > MAX_POINTS) this.pts.length = MAX_POINTS;
    this.recompute();
  }

  recompute() {
    let prev = this.head, acc = 0;
    for (let k = 0; k < this.pts.length; k++) {
      const p = this.pts[k];
      acc += Math.hypot(p.x - prev.x, p.z - prev.z);
      this.cum[k] = acc;
      prev = p;
    }
  }

  // Point at arc length s behind the head (s < 0 extrapolates ahead along the heading).
  point(s, out) {
    if (s <= 0) {
      out.x = this.head.x - Math.sin(this.heading) * s;
      out.z = this.head.z - Math.cos(this.heading) * s;
      return out;
    }
    const cum = this.cum, n = this.pts.length;
    if (s >= cum[n - 1]) { out.x = this.pts[n - 1].x; out.z = this.pts[n - 1].z; return out; }
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid + 1; else hi = mid; }
    const prev = lo === 0 ? this.head : this.pts[lo - 1];
    const s0 = lo === 0 ? 0 : cum[lo - 1];
    const seg = cum[lo] - s0;
    const f = seg > 0 ? (s - s0) / seg : 0;
    out.x = prev.x + (this.pts[lo].x - prev.x) * f;
    out.z = prev.z + (this.pts[lo].z - prev.z) * f;
    return out;
  }

  lateral(s) { return this.undA * Math.sin((2 * Math.PI * s) / 2.9 - this.undPhase); }

  // How far the front of the body is raised off the ground at arc length s (the threat posture).
  liftAt(s) { return this.curlAt(s, _curl).lift; }

  // Full pose of the body at arc length s: position over the ground, yaw, pitch and roll.
  pose(s, out) {
    const { along, lift, angle } = this.curlAt(s, _curl);
    const a = this.point(this.curlAt(s - 0.09, _curl2).along, _a), b = this.point(this.curlAt(s + 0.09, _curl2).along, _b);
    let yaw = Math.atan2(a.x - b.x, a.z - b.z);
    const c = this.point(along, _c);
    const u = this.lateral(s);
    const du = (this.lateral(s + 0.02) - this.lateral(s - 0.02)) / 0.04;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const x = c.x + rx * u, z = c.z + rz * u;
    yaw -= Math.atan(du);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), Rx = Math.cos(yaw), Rz = -Math.sin(yaw);
    const g = this.ground;
    const hf = g.body(x + fx * 0.15, z + fz * 0.15);
    const hb = g.body(x - fx * 0.15, z - fz * 0.15);
    const hr = g.body(x + Rx * 0.25, z + Rz * 0.25), hl = g.body(x - Rx * 0.25, z - Rz * 0.25);
    out.x = x; out.z = z;
    out.y = g.body(x, z) + BODY_H + lift;
    out.yaw = yaw;
    out.pitch = Math.atan2(hb - hf, 0.3) - angle;   // nose up is negative pitch
    out.roll = Math.atan2(hr - hl, 0.5);
    return out;
  }
}

const _a = { x: 0, z: 0 }, _b = { x: 0, z: 0 }, _c = { x: 0, z: 0 };
const _curl = { along: 0, lift: 0, angle: 0 }, _curl2 = { along: 0, lift: 0, angle: 0 };
const _e = new THREE.Euler(0, 0, 0, "YXZ");
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

export function poseMatrix(pose, m, q) {
  _e.set(pose.pitch, pose.yaw, pose.roll, "YXZ");
  q.setFromEuler(_e);
  _p.set(pose.x, pose.y, pose.z);
  return m.compose(_p, q, _one);
}

export const newPose = () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 });
