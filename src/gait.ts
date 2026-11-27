/**
 * The legs' stepping: 28 feet planted and swung in a retrograde metachronal wave (each leg steps a
 * little after the one in front, left and right in antiphase). The intended speed sets how fast the
 * legs step and how long each stride is; a foot left behind or stretched out of reach steps early,
 * and the legs on a reared-up front come off the ground and pedal in the air.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { BODY, LEG, WALKING, legScale, segS, segWidth } from "./dimensions.js";
import type { BugStats } from "./stats.js";
import { newPose } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { fract, lerp, wrapHalf } from "./util.js";

export const LAG = 1 / 6.5;              // phase lag per segment: about 6.5 segments per leg wave
const MIN_SWING_TIME = 0.22;             // a swing always finishes this fast, so a stopped animal stands on all feet
export const UP = new THREE.Vector3(0, 1, 0);
/**
 * The tarsus runs from the ankle down and out to the foothold at this slope (outward per unit up);
 * its share of height and of horizontal reach follow from it.
 */
export const TARSUS_SLOPE = 0.9;
const TARSUS_UP = 1 / Math.hypot(TARSUS_SLOPE, 1), TARSUS_IN = TARSUS_SLOPE / Math.hypot(TARSUS_SLOPE, 1);

/** Stride length at speed v: long strides, as long legs allow. */
export const stride = (v: number): number => 0.78 + 0.42 * clamp((v - 0.8) / 4, 0, 1);
/** Duty factor at speed v: the share of a step cycle a foot is planted. */
export const duty = (v: number): number => lerp(0.66, 0.4, clamp((v - 0.4) / 4.4, 0, 1));
/**
 * A foot touches down ahead of its neutral spot by more than it lifts off behind it, so each leg
 * visibly reaches forward, plants, and then drives the body past it.
 */
const REACH_BIAS = 0.14;
const STRAIN_REACH = 0.995;              // a planted foot this far out of its reach steps early
const LAND_REACH = 0.96;                 // a step lands no farther out than this, inside the strain
/**
 * A step lands no nearer in than this share of its reach where the ground allows: walking in the open
 * fewer than one landing in a thousand comes this close, and every leg found buried landed nearer (0.22).
 */
const CRAMP_REACH = 0.3;
/** Where a cramped landing is tried instead, in strides along the body: its own spot, then ahead, then behind. */
const LANDING_SHIFTS = [0, -0.25, 0.25, -0.5, 0.5] as const;
/**
 * Swing: the foot is thrown forward fast, slightly past its foothold, and pulled back onto it
 * (protraction then a claw strike), rising early and coming down steeply.
 */
const swingAlong = (t: number): number => 1 - Math.pow(1 - t, 2.2) + 0.08 * Math.sin(Math.PI * t) * t;
const swingUp = (t: number): number => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8);

/** One walking leg's state. */
export interface Leg {
  readonly i: number;
  readonly side: number;
  /** Its phase in step cycles: the fractional part below the duty factor is stance. */
  p: number;
  planted: boolean;
  /** Raised off the ground with the front of the body (the threat posture). */
  aerial: boolean;
  /** The step cycle it was last planted in. */
  plantCycle: number;
  readonly foot: THREE.Vector3;
  /** Where the foot lifted off for its current swing. */
  readonly lift: THREE.Vector3;
  swingStart: number;
  swingEnd: number;
  readonly knee: THREE.Vector3;
  readonly hip: THREE.Vector3;
  readonly ankle: THREE.Vector3;
}

const _pose = newPose();
const _target = new THREE.Vector3(), _land = new THREE.Vector3(), _try = new THREE.Vector3(), _hip = new THREE.Vector3();
const _out = new THREE.Vector3(), _dirT = new THREE.Vector3(), _ankle = new THREE.Vector3(), _d = new THREE.Vector3();

export class Gait {
  private readonly body: Body;
  readonly legs: Leg[] = [];

  /**
   * Every leg standing, wave-ordered, as for a body at rest: each foot where a step p cycles into its
   * stance would have put it down, so within reach as every landing is.
   */
  constructor(body: Body) {
    this.body = body;
    const S = stride(0), D = duty(0);
    for (let i = 0; i < WALKING; i++) for (const side of [-1, 1]) {
      const p = fract(-i * LAG + (side < 0 ? 0.5 : 0)) * D * 0.999;
      const leg = { i, side, p, planted: true, aerial: false, plantCycle: 0, foot: new THREE.Vector3(), lift: new THREE.Vector3(),
        swingStart: 0, swingEnd: 0, knee: new THREE.Vector3(), hip: new THREE.Vector3(), ankle: new THREE.Vector3() };
      this.landingSpot(leg, -p, S, D, leg.foot);
      this.legs.push(leg);
    }
  }

  /** Move every leg by (dx, dz): the world wrapped round under the centipede. */
  shift(dx: number, dz: number): void {
    for (const leg of this.legs) {
      for (const v of [leg.foot, leg.lift, leg.knee, leg.hip, leg.ankle]) { v.x += dx; v.z += dz; }
    }
  }

  /**
   * Where leg (i, side)'s foot rests relative to the body pose at arc length s, off any obstacle.
   *
   * Args:
   *   i (number): the segment.
   *   side (number): -1 left, 1 right.
   *   s (number): arc length behind the head.
   *   out (THREE.Vector3): written and returned, standing on the surface.
   *
   * Returns:
   *   THREE.Vector3: out.
   */
  neutralFoot(i: number, side: number, s: number, out: THREE.Vector3): THREE.Vector3 {
    const pose = this.body.trail.pose(s, _pose);
    const ls = legScale(i);
    // the longer rear legs spend their extra length reaching back more than out
    const lat = side * (segWidth(i) + LEG.lateral * Math.pow(ls, 0.75));
    // splayed all round like a spider's: the front legs reach forward, the rear ones far back
    const fwd = lerp(0.55, -0.65, i / (WALKING - 1)) * ls;
    const rx = Math.cos(pose.yaw), rz = -Math.sin(pose.yaw), fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    out.x = pose.x + rx * lat + fx * fwd;
    out.z = pose.z + rz * lat + fz * fwd;
    this.body.offRocks(out);
    out.y = this.body.ground.surface(out.x, out.z) + 0.004;
    return out;
  }

  /**
   * How far out a foot sits from its hip, as a share of the farthest it can (femur and tibia at 97%
   * of full extension); given a limit, first pulls it back to that share.
   *
   * Args:
   *   leg (Leg): the leg.
   *   foot (THREE.Vector3): the foot, pulled in (and off obstacles) when past the limit.
   *   limit (number): the share to pull it back to, or 0 not to.
   *
   * Returns:
   *   number: the share, 1 at the limit of its reach.
   */
  reach(leg: Leg, foot: THREE.Vector3, limit = 0): number {
    const i = leg.i, ls = legScale(i);
    _hip.set(leg.side * segWidth(i) * 0.9, BODY.hipY, 0).applyMatrix4(this.body.segMat(i));
    const T = LEG.tarsus * ls, ab = 0.97 * (LEG.femur + LEG.tibia) * ls;
    const dy = foot.y + 0.02 + TARSUS_UP * T - _hip.y;
    const max = Math.sqrt(Math.max(ab * ab - dy * dy, 0)) + TARSUS_IN * T;
    const hx = foot.x - _hip.x, hz = foot.z - _hip.z, h = Math.hypot(hx, hz);
    if (limit > 0 && h > max * limit) {
      foot.x = _hip.x + (hx / h) * max * limit;
      foot.z = _hip.z + (hz / h) * max * limit;
      this.body.offRocks(foot);
      return Math.hypot(foot.x - _hip.x, foot.z - _hip.z) / max;
    }
    return h / max;
  }

  /**
   * Where a swinging foot comes down, `remaining` step cycles before touchdown: ahead of its neutral
   * spot by what the body will cover meanwhile plus the reach bias, off the rocks, and a margin
   * inside the reach that makes a planted foot step again (or a still body whose landing spot is out
   * of reach would set the foot down and pick it straight back up).
   */
  landingSpot(leg: Leg, remaining: number, S: number, D: number, out: THREE.Vector3): THREE.Vector3 {
    const s = segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS);
    // a rock covering the usual foothold pushes the foot to its edge, which beside a hugged rock can be
    // in under the hip, where the folded leg's knee is forced out into whatever rises there: the foot
    // lands instead a little ahead along the body, or behind, wherever the rock's edge first lies far
    // enough out, or failing that, at the farthest out of those
    let best = -1;
    for (const shift of LANDING_SHIFTS) {
      this.neutralFoot(leg.i, leg.side, s + shift * S, _try);
      const share = this.reach(leg, _try, LAND_REACH);
      if (share > best) { best = share; out.copy(_try); }
      if (share >= CRAMP_REACH) break;
    }
    out.y = this.body.ground.surface(out.x, out.z) + 0.004;
    return out;
  }

  /**
   * How hard the planted legs are pushing, relative to an even stroke: the mean over every foot on
   * the ground of its stroke profile, 1 + 0.5 cos(2 pi (x - 1/2)) for stance progress x in [0, 1).
   * Spread evenly round the wave it averages to 1; when few feet are down, or they are all loading or
   * unloading together, it is less.
   */
  propulsion(D: number): number {
    let sum = 0, n = 0;
    for (const leg of this.legs) {
      if (!leg.planted || leg.aerial) continue;
      const x = Math.min(fract(leg.p) / D, 1);
      sum += 1 + 0.5 * Math.cos(2 * Math.PI * (x - 0.5));
      n++;
    }
    return n === 0 ? 0 : clamp(sum / n, 0, 1.25) * Math.min(1, n / 8);
  }

  /** A raised leg in the threat posture: held out and forward from its segment, pedalling slowly. */
  private holdAerial(leg: Leg, dt: number, t: number): void {
    const i = leg.i, ls = legScale(i), w = segWidth(i), M = this.body.segMat(i);
    const k = t * 5.5 + i * 1.3 + (leg.side > 0 ? 1.6 : 0);
    _target.set(leg.side * (w + 0.3 * ls + 0.04 * Math.sin(k)), -0.07 + 0.05 * Math.sin(k + 1.2), 0.12 + 0.06 * Math.cos(k))
      .applyMatrix4(M);
    _target.y = Math.max(_target.y, this.body.ground.surface(_target.x, _target.z) + 0.03);
    leg.foot.lerp(_target, Math.min(1, dt * 9));
    // while the body swings up the foot trails it; never let it trail past what the leg can reach
    // (the ankle placed as the skeleton places it, kept within 97% of femur plus tibia from the hip)
    _hip.set(leg.side * w * 0.9, BODY.hipY, 0).applyMatrix4(M);
    _out.set(leg.foot.x - _hip.x, 0, leg.foot.z - _hip.z).normalize();
    _dirT.copy(_out).multiplyScalar(-TARSUS_SLOPE).add(UP).normalize();
    _ankle.copy(leg.foot).addScaledVector(UP, 0.02).addScaledVector(_out, 0.006).addScaledVector(_dirT, LEG.tarsus * ls);
    const max = 0.97 * (LEG.femur + LEG.tibia) * ls, d = _ankle.distanceTo(_hip);
    if (d > max) leg.foot.add(_d.subVectors(_hip, _ankle).multiplyScalar((d - max) / d));
  }

  /**
   * The height of the highest ground between a swinging foot's lift-off point and its target, above
   * the straight line joining them, so the arc clears the edge of a stone it steps onto or off.
   */
  private stepClearance(leg: Leg, target: THREE.Vector3): number {
    let m = 0;
    for (let k = 1; k < 5; k++) {
      const f = k / 5;
      const x = lerp(leg.lift.x, target.x, f), z = lerp(leg.lift.z, target.z, f);
      m = Math.max(m, this.body.ground.surface(x, z) + 0.01 - lerp(leg.lift.y, target.y, f));
    }
    return m;
  }

  /**
   * Step every leg on by one frame.
   *
   * Args:
   *   dt (number): the frame's length.
   *   t (number): the clock.
   *   phi (number): the gait clock, in step cycles.
   *   dPhi (number): how far the gait clock advanced this frame.
   *   v (number): the body's speed.
   *   S (number): the stride.
   *   D (number): the duty factor.
   *   stats (BugStats): where forced steps are counted.
   */
  update(dt: number, t: number, phi: number, dPhi: number, v: number, S: number, D: number, stats: BugStats): void {
    const swingH = 0.06 + 0.03 * clamp(v / 3, 0, 1);
    const ground = this.body.ground;
    for (const leg of this.legs) {
      // legs on the raised front of the body come off the ground, and go back down when it lowers
      if (this.body.trail.liftAt(segS(leg.i)) > 0.05) {
        leg.aerial = true;
        leg.planted = false;
        this.holdAerial(leg, dt, t);
        continue;
      }
      if (leg.aerial) {
        leg.aerial = false;
        leg.lift.copy(leg.foot);
        leg.swingStart = leg.p;
        leg.swingEnd = leg.p + 0.35;
      }
      const ideal = phi - leg.i * LAG + (leg.side < 0 ? 0.5 : 0);
      // advance with the gait clock, nudged back into the wave but never brought to a halt
      let dp = dPhi * (1 + clamp(0.9 * wrapHalf(ideal - leg.p), -0.45, 0.45));
      if (!leg.planted) dp = Math.max(dp, (dt * (1 - D)) / MIN_SWING_TIME);
      leg.p += dp;
      if (leg.planted) this.maybeLift(leg, S, D, stats);
      if (!leg.planted) this.swing(leg, S, D, swingH, ground);
    }
  }

  /** A planted leg lifts at the end of its stance, or early when it is left behind or strained. */
  private maybeLift(leg: Leg, S: number, D: number, stats: BugStats): void {
    const skipped = Math.floor(leg.p) > leg.plantCycle;
    // a foot left too far behind (a sharp turn, a slide along a rock) steps early, as real legs do,
    // but only when a step would move it: beside a rock whose footprint covers the usual foothold,
    // the foot already stands where a step would put it down
    this.neutralFoot(leg.i, leg.side, segS(leg.i), _target);
    const lag = Math.hypot(leg.foot.x - _target.x, leg.foot.z - _target.z);
    const left = lag > 0.75 * S + 0.06 && leg.foot.distanceTo(this.landingSpot(leg, 0, S, D, _land)) > 0.3 * S;
    const strained = left || this.reach(leg, leg.foot) > STRAIN_REACH;
    const early = fract(leg.p) < D;          // still in its stance
    if (early && !skipped && !strained) return;
    leg.planted = false;
    leg.lift.copy(leg.foot);
    leg.swingStart = leg.p;
    leg.swingEnd = early ? leg.p + (1 - D) : Math.floor(leg.p) + 1;
    if (strained && early) stats.forcedSteps++;
  }

  /** A swinging foot follows its arc toward the landing spot, and plants when its swing is done. */
  private swing(leg: Leg, S: number, D: number, swingH: number, ground: Body["ground"]): void {
    this.landingSpot(leg, Math.max(leg.swingEnd - leg.p, 0), S, D, _target);
    if (leg.p >= leg.swingEnd) {
      leg.foot.copy(_target);
      leg.planted = true;
      leg.plantCycle = Math.floor(leg.swingEnd + 1e-9);
      return;
    }
    const t = clamp((leg.p - leg.swingStart) / (leg.swingEnd - leg.swingStart), 0, 1);
    const clear = this.stepClearance(leg, _target);
    leg.foot.lerpVectors(leg.lift, _target, swingAlong(t));
    this.body.offRocks(leg.foot);
    const arc = clear > 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.5) : swingUp(t);
    const rise = (swingH * legScale(leg.i) + clear) * arc;
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004) + rise;
    // the reach is judged at the lifted height, then the foot is kept off whatever it was pulled over
    this.reach(leg, leg.foot, 1);
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004 + rise * 0.5);
  }
}
