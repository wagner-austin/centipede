/**
 * The head's path. Every body segment rides this path a fixed arc length behind the head, which is
 * how a real centipede's body follows its head ("follow the leader"). The height comes from the
 * ground's body surface, which rises smoothly over stones, so the body drapes over them.
 */
import * as THREE from "three";
import { BODY_H } from "./dimensions.js";
import { firstAtLeast, held, smoothstep } from "./util.js";

const STEP = 0.03;
const MAX_POINTS = 460;
/**
 * The threat posture curls the front of the body up off the ground: the bend starts REAR_PIVOT back
 * along the body and steepens toward the head, which ends REAR_ANGLE above level (the front half of
 * the body in the air). The body bends rather than stretches: each raised segment keeps its arc
 * length, so the raised part draws back over the path.
 */
export const REAR_PIVOT = 2.1;
export const REAR_ANGLE = 1.35;
const REAR_SAMPLES = 64;

/** A point on the ground plane. */
export interface Point2 { x: number; z: number }

/** A body pose: position, and yaw, pitch (nose up negative) and roll. */
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }

/** The heights a body and a foot read from the ground. */
export interface BodyGround {
  /** What the body rides on at (x, z). */
  body(x: number, z: number): number;
}

/** Where a body arc length sits in the curl: the path arc length under it, its lift and nose-up angle. */
interface CurlPoint { along: number; lift: number; angle: number }

interface CurlTable {
  rear: number;
  readonly along: Float64Array;
  readonly lift: Float64Array;
  readonly angle: Float64Array;
}

/** A fresh pose at the origin. */
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 });

export class Trail {
  private readonly ground: BodyGround;
  /** 0..1: how far into the defensive posture. */
  rear = 0;
  readonly head: Point2;
  heading: number;
  private readonly pts: Point2[] = [];
  /** The arc length from the head to each point, summed chord by chord. */
  private readonly cum = new Float64Array(MAX_POINTS);
  /** Lateral undulation amplitude (grows with speed). */
  undA = 0;
  undPhase = 0;
  /** The curl, tabulated from the head (index 0) back to the pivot. */
  private readonly curl: CurlTable = { rear: -1, along: new Float64Array(REAR_SAMPLES + 1),
    lift: new Float64Array(REAR_SAMPLES + 1), angle: new Float64Array(REAR_SAMPLES + 1) };

  /**
   * A straight path behind a head at (x, z) facing `heading`.
   *
   * Args:
   *   x (number): the head's x.
   *   z (number): the head's z.
   *   heading (number): the head's heading (0 faces +z).
   *   ground (BodyGround): what the body rides on.
   */
  constructor(x: number, z: number, heading: number, ground: BodyGround) {
    this.ground = ground;
    this.head = { x, z };
    this.heading = heading;
    for (let k = 1; k <= MAX_POINTS; k++) {
      this.pts.push({ x: x - Math.sin(heading) * k * STEP, z: z - Math.cos(heading) * k * STEP });
    }
    this.recompute();
  }

  /**
   * The curl table for the current posture, rebuilt when it has changed: integrated from the pivot
   * toward the head, each step of body length going cos(angle) along the path and sin(angle) up.
   */
  private curlTable(): CurlTable {
    const c = this.curl;
    if (c.rear === this.rear) return c;
    c.rear = this.rear;
    const r = this.rear * this.rear * (3 - 2 * this.rear);
    const ds = REAR_PIVOT / REAR_SAMPLES;
    const angleAt = (s: number): number => r * REAR_ANGLE * smoothstep(0, 1, 1 - s / REAR_PIVOT);
    c.along[REAR_SAMPLES] = REAR_PIVOT; c.lift[REAR_SAMPLES] = 0; c.angle[REAR_SAMPLES] = 0;
    for (let k = REAR_SAMPLES - 1; k >= 0; k--) {
      const a = angleAt((k + 0.5) * ds), next = k + 1;
      c.along[k] = held(c.along[next], next, c.along.length) - Math.cos(a) * ds;
      c.lift[k] = held(c.lift[next], next, c.lift.length) + Math.sin(a) * ds;
      c.angle[k] = angleAt(k * ds);
    }
    return c;
  }

  /**
   * Where body arc length s sits in the curl. Behind the pivot, or standing, the body lies on its path.
   *
   * Args:
   *   s (number): arc length behind the head (negative is ahead of it).
   *   out (CurlPoint): written and returned.
   *
   * Returns:
   *   CurlPoint: out.
   */
  private curlAt(s: number, out: CurlPoint): CurlPoint {
    if (this.rear <= 0 || s >= REAR_PIVOT) { out.along = s; out.lift = 0; out.angle = 0; return out; }
    const c = this.curlTable();
    if (s <= 0) {
      // ahead of the head (sampling for the head's own tangent): straight on along the last angle
      out.angle = held(c.angle[0], 0, c.angle.length);
      out.along = held(c.along[0], 0, c.along.length) + s * Math.cos(out.angle);
      out.lift = held(c.lift[0], 0, c.lift.length) - s * Math.sin(out.angle);
      return out;
    }
    // s is under REAR_PIVOT, so f is under REAR_SAMPLES, and the sample after k is in the table
    const f = (s / REAR_PIVOT) * REAR_SAMPLES, k = Math.floor(f), w = f - k, next = k + 1;
    const mix = (t: Float64Array): number => {
      const a = held(t[k], k, t.length);
      return a + (held(t[next], next, t.length) - a) * w;
    };
    out.along = mix(c.along);
    out.lift = mix(c.lift);
    out.angle = mix(c.angle);
    return out;
  }

  /**
   * Move the head and lay down evenly spaced points behind it.
   *
   * Args:
   *   nx (number): the head's new x.
   *   nz (number): the head's new z.
   */
  advance(nx: number, nz: number): void {
    this.head.x = nx; this.head.z = nz;
    let first = held(this.pts[0], 0, this.pts.length);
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

  /**
   * Move the head and every point by (dx, dz): the world wrapped round under the centipede.
   *
   * Args:
   *   dx (number): along x.
   *   dz (number): along z.
   */
  shift(dx: number, dz: number): void {
    this.head.x += dx; this.head.z += dz;
    for (const p of this.pts) { p.x += dx; p.z += dz; }
  }

  private recompute(): void {
    let prev = this.head, acc = 0;
    for (const [k, p] of this.pts.entries()) {
      acc += Math.hypot(p.x - prev.x, p.z - prev.z);
      this.cum[k] = acc;
      prev = p;
    }
  }

  /**
   * The point at arc length s behind the head.
   *
   * Args:
   *   s (number): arc length; negative extrapolates ahead along the heading, past the end holds the last point.
   *   out (Point2): written and returned.
   *
   * Returns:
   *   Point2: out.
   */
  point(s: number, out: Point2): Point2 {
    if (s <= 0) {
      out.x = this.head.x - Math.sin(this.heading) * s;
      out.z = this.head.z - Math.cos(this.heading) * s;
      return out;
    }
    // s lies on the segment ending at the first point at least s back (the head's own segment for the
    // first), and past the last point it is the last point
    const cum = this.cum, n = this.pts.length, end = n - 1, lo = firstAtLeast(cum, n, s);
    if (lo > end) { const last = held(this.pts[end], end, n); out.x = last.x; out.z = last.z; return out; }
    const before = lo - 1, prev = lo === 0 ? this.head : held(this.pts[before], before, n);
    const s0 = lo === 0 ? 0 : held(cum[before], before, cum.length);
    const f = (s - s0) / (held(cum[lo], lo, cum.length) - s0);
    const p = held(this.pts[lo], lo, n);
    out.x = prev.x + (p.x - prev.x) * f;
    out.z = prev.z + (p.z - prev.z) * f;
    return out;
  }

  /** The sideways undulation at arc length s. */
  lateral(s: number): number { return this.undA * Math.sin((2 * Math.PI * s) / 2.9 - this.undPhase); }

  /** How far the front of the body is raised off the ground at arc length s (the threat posture). */
  liftAt(s: number): number { return this.curlAt(s, _curl).lift; }

  /**
   * The full pose of the body at arc length s: position over the ground, yaw, pitch and roll.
   *
   * Args:
   *   s (number): arc length behind the head.
   *   out (Pose): written and returned.
   *
   * Returns:
   *   Pose: out.
   */
  pose(s: number, out: Pose): Pose {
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
    out.pitch = Math.atan2(hb - hf, 0.3) - angle;
    out.roll = Math.atan2(hr - hl, 0.5);
    return out;
  }
}

const _a: Point2 = { x: 0, z: 0 }, _b: Point2 = { x: 0, z: 0 }, _c: Point2 = { x: 0, z: 0 };
const _curl: CurlPoint = { along: 0, lift: 0, angle: 0 }, _curl2: CurlPoint = { along: 0, lift: 0, angle: 0 };
const _e = new THREE.Euler(0, 0, 0, "YXZ");
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

/**
 * The matrix placing something at a pose.
 *
 * Args:
 *   pose (Pose): where, and which way round.
 *   m (THREE.Matrix4): written and returned.
 *   q (THREE.Quaternion): written with the pose's rotation.
 *
 * Returns:
 *   THREE.Matrix4: m.
 */
export function poseMatrix(pose: Pose, m: THREE.Matrix4, q: THREE.Quaternion): THREE.Matrix4 {
  _e.set(pose.pitch, pose.yaw, pose.roll, "YXZ");
  q.setFromEuler(_e);
  _p.set(pose.x, pose.y, pose.z);
  return m.compose(_p, q, _one);
}
