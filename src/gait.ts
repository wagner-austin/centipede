/**
 * The legs' stepping: 28 feet planted and swung in a retrograde metachronal wave (each leg steps a
 * little after the one in front, left and right in antiphase). The intended speed sets how fast the
 * legs step and how long each stride is; a foot left behind or stretched out of reach steps early,
 * and the legs on a reared-up front come off the ground and pedal in the air.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { LEG, WALKING, legScale, segS, segWidth } from "./dimensions.js";
import { ankleInboard, ankleRise, hipOf, legInside, placeTarsus, poseLeg, type LegPose } from "./leg-pose.js";
import type { BugStats } from "./stats.js";
import { newPose } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { fract, lerp, wrapHalf } from "./util.js";

export const LAG = 1 / 6.5;              // phase lag per segment: about 6.5 segments per leg wave
const MIN_SWING_TIME = 0.22;             // a swing always finishes this fast, so a stopped animal stands on all feet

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
 * Where a foot is set down when its own spot is no foothold, in strides along the body: its own spot,
 * then a quarter and a half stride ahead and behind, the first the leg can stand on.
 */
const LANDING_SHIFTS = [0, -0.25, 0.25, -0.5, 0.5] as const;
/**
 * A foothold leaves its leg no more folded than this: the hip-to-ankle distance this share of the way
 * from fully folded (femur minus tibia) to straight (femur plus tibia). Near the fold the knee's
 * direction swings with the slightest movement of the body, so a foot set down there is drawn clear
 * one frame and with its knee in the ground the next (as leg 8 was, landed at 0.0); walking in the
 * open, fewer than one planted leg in a thousand folds tighter than 0.12.
 */
const FOLD_LAND = 0.1;
/** A foot finding no foothold at the end of its swing swings again over this share of a swing, held up. */
const RESWING = 0.5;
/**
 * Swing: the foot is thrown forward fast, slightly past its foothold, and pulled back onto it
 * (protraction then a claw strike), rising early and coming down steeply.
 */
const swingAlong = (t: number): number => 1 - Math.pow(1 - t, 2.2) + 0.08 * Math.sin(Math.PI * t) * t;
const swingUp = (t: number): number => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8);

/** A foot on the ground, set down in step cycle `cycle`. */
export interface Planted {
  readonly kind: "planted";
  readonly cycle: number;
}

/** A foot in the air on its way to a foothold, from the leg's lift point over phases start to end. */
export interface Swinging {
  readonly kind: "swinging";
  readonly start: number;
  readonly end: number;
}

/** A leg raised off the ground with the front of the body (the threat posture). */
export interface Aerial {
  readonly kind: "aerial";
}

const AERIAL: Aerial = { kind: "aerial" };

/** One walking leg's state. */
export interface Leg {
  readonly i: number;
  readonly side: number;
  /** Its phase in step cycles: the fractional part below the duty factor is stance. */
  p: number;
  /** Where it is in its step; only a swing has a start and an end, only a planted foot a cycle. */
  step: Planted | Swinging | Aerial;
  readonly foot: THREE.Vector3;
  /** Where the foot lifted off for its current swing. */
  readonly lift: THREE.Vector3;
  readonly knee: THREE.Vector3;
  readonly hip: THREE.Vector3;
  readonly ankle: THREE.Vector3;
}

const _pose = newPose();
const _target = new THREE.Vector3(), _land = new THREE.Vector3(), _try = new THREE.Vector3(), _hip = new THREE.Vector3();
const _d = new THREE.Vector3();
/** The hip reach measures from, its own so no caller depends on reach having written _hip. */
const _reachHip = new THREE.Vector3();
/** Where a foothold being judged, or a raised foot held within reach, poses its leg. */
const _trial: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };

export class Gait {
  private readonly body: Body;
  readonly legs: Leg[] = [];

  /**
   * Every leg standing, wave-ordered, as for a body at rest: each foot where a step p cycles into its
   * stance would have put it down, so a foothold as every landing is.
   *
   * Raises:
   *   Error: NO_FOOTHOLD_AT_START when some leg has no foothold where the body lies.
   */
  constructor(body: Body) {
    this.body = body;
    const S = stride(0), D = duty(0);
    for (let i = 0; i < WALKING; i++) for (const side of [-1, 1]) {
      const p = fract(-i * LAG + (side < 0 ? 0.5 : 0)) * D * 0.999;
      // set down in the first step cycle, p cycles ago
      const step: Planted = { kind: "planted", cycle: 0 };
      const leg = { i, side, p, step, foot: new THREE.Vector3(), lift: new THREE.Vector3(),
        knee: new THREE.Vector3(), hip: new THREE.Vector3(), ankle: new THREE.Vector3() };
      if (!this.landingSpot(leg, -p, S, D, leg.foot)) {
        throw new Error(`NO_FOOTHOLD_AT_START: leg ${i} on side ${side} has nowhere within reach to stand clear of the ground`);
      }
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
   * The farthest out from the hip, along the ground, a foot at this height can stand: where the ankle
   * the tarsus puts on it (leg-pose.ts) lies at 97% of femur plus tibia from the hip.
   */
  private farthest(leg: Leg, hip: THREE.Vector3, foot: THREE.Vector3): number {
    const ab = 0.97 * (LEG.femur + LEG.tibia) * legScale(leg.i), dy = foot.y + ankleRise(leg.i) - hip.y;
    return Math.sqrt(Math.max(ab * ab - dy * dy, 0)) + ankleInboard(leg.i);
  }

  /**
   * How far out a foot sits from its hip, as a share of the farthest it can.
   *
   * Args:
   *   leg (Leg): the leg.
   *   foot (THREE.Vector3): the foot.
   *
   * Returns:
   *   number: the share, 1 at the limit of its reach.
   */
  reach(leg: Leg, foot: THREE.Vector3): number {
    const hip = hipOf(this.body, leg.i, leg.side, _reachHip);
    return Math.hypot(foot.x - hip.x, foot.z - hip.z) / this.farthest(leg, hip, foot);
  }

  /**
   * Pull a foot past `limit` of its reach straight back toward the hip to that share, and keep it off
   * the boulders.
   *
   * Args:
   *   leg (Leg): the leg.
   *   foot (THREE.Vector3): the foot, moved.
   *   limit (number): the share of its reach it may sit at.
   */
  private pullIn(leg: Leg, foot: THREE.Vector3, limit: number): void {
    const hip = hipOf(this.body, leg.i, leg.side, _reachHip);
    const hx = foot.x - hip.x, hz = foot.z - hip.z;
    // the share of the way out from the hip it keeps: all of it within the limit
    const keep = Math.min(1, (this.farthest(leg, hip, foot) * limit) / Math.hypot(hx, hz));
    foot.x -= hx * (1 - keep);
    foot.z -= hz * (1 - keep);
    this.body.offRocks(foot);
  }

  /**
   * Where a swinging foot comes down, `remaining` step cycles before touchdown: ahead of its neutral
   * spot by what the body will cover meanwhile plus the reach bias, off the rocks, and a margin
   * inside the reach that makes a planted foot step again (or a still body whose landing spot is out
   * of reach would set the foot down and pick it straight back up).
   *
   * A rock covering that spot pushes it to the rock's edge, which beside a hugged rock can lie in under
   * the hip, where the folded leg's knee is forced out into whatever rises there; so each spot is
   * judged by posing the leg on it, and the foot comes down at the first of its own spot and the
   * spots along the body (LANDING_SHIFTS) that is a foothold.
   *
   * Args:
   *   leg (Leg): the leg.
   *   remaining (number): step cycles before touchdown.
   *   S (number): the stride.
   *   D (number): the duty factor.
   *   out (THREE.Vector3): written: the foothold, or when none of the spots is one, the leg's own spot.
   *
   * Returns:
   *   boolean: whether out is a foothold (see standable).
   */
  landingSpot(leg: Leg, remaining: number, S: number, D: number, out: THREE.Vector3): boolean {
    const s = segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS);
    for (const shift of LANDING_SHIFTS) {
      this.neutralFoot(leg.i, leg.side, s + shift * S, _try);
      this.pullIn(leg, _try, LAND_REACH);
      _try.y = this.body.ground.surface(_try.x, _try.z) + 0.004;
      if (this.standable(leg, _try)) { out.copy(_try); return true; }
    }
    this.neutralFoot(leg.i, leg.side, s, out);
    this.pullIn(leg, out, LAND_REACH);
    out.y = this.body.ground.surface(out.x, out.z) + 0.004;
    return false;
  }

  /**
   * Whether the leg can stand with its foot here: within the reach a planted foot keeps (the push off
   * a rock can carry a spot drawn in to LAND_REACH back out past it), not folded tighter than
   * FOLD_LAND, and posed on it as it is drawn, with no part of femur or tibia in soil, stone or a boulder.
   */
  standable(leg: Leg, foot: THREE.Vector3): boolean {
    if (this.reach(leg, foot) > STRAIN_REACH) return false;
    hipOf(this.body, leg.i, leg.side, _hip);
    const ls = legScale(leg.i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const dist = poseLeg(this.body, leg.i, _hip, foot, _trial);
    if ((dist - folded) / (a + b - folded) < FOLD_LAND) return false;
    return !legInside(this.body, _hip, _trial.knee, _trial.ankle);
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
      if (leg.step.kind !== "planted") continue;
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
    hipOf(this.body, i, leg.side, _hip);
    placeTarsus(i, _hip, leg.foot, _trial);
    const ankle = _trial.ankle, max = 0.97 * (LEG.femur + LEG.tibia) * ls, d = ankle.distanceTo(_hip);
    leg.foot.add(_d.subVectors(_hip, ankle).multiplyScalar(Math.max(0, d - max) / d));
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
   *   stats (BugStats): where forced steps and missed footholds are counted.
   */
  update(dt: number, t: number, phi: number, dPhi: number, v: number, S: number, D: number, stats: BugStats): void {
    const swingH = 0.06 + 0.03 * clamp(v / 3, 0, 1);
    for (const leg of this.legs) {
      // legs on the raised front of the body come off the ground, and go back down when it lowers
      if (this.body.trail.liftAt(segS(leg.i)) > 0.05) {
        leg.step = AERIAL;
        this.holdAerial(leg, dt, t);
        continue;
      }
      if (leg.step.kind === "aerial") {
        leg.lift.copy(leg.foot);
        leg.step = { kind: "swinging", start: leg.p, end: leg.p + 0.35 };
      }
      const ideal = phi - leg.i * LAG + (leg.side < 0 ? 0.5 : 0);
      // advance with the gait clock, nudged back into the wave but never brought to a halt
      let dp = dPhi * (1 + clamp(0.9 * wrapHalf(ideal - leg.p), -0.45, 0.45));
      if (leg.step.kind === "swinging") dp = Math.max(dp, (dt * (1 - D)) / MIN_SWING_TIME);
      leg.p += dp;
      if (leg.step.kind === "planted") this.maybeLift(leg, leg.step, S, D, stats);
      if (leg.step.kind === "swinging") this.swing(leg, leg.step, S, D, swingH, stats);
    }
  }

  /** A planted leg lifts at the end of its stance, or early when it is left behind or strained. */
  private maybeLift(leg: Leg, planted: Planted, S: number, D: number, stats: BugStats): void {
    const skipped = Math.floor(leg.p) > planted.cycle;
    // a foot left too far behind (a sharp turn, a slide along a rock) steps early, as real legs do,
    // but only when a step would move it: beside a rock whose footprint covers the usual foothold,
    // the foot already stands where a step would put it down
    this.neutralFoot(leg.i, leg.side, segS(leg.i), _target);
    const lag = Math.hypot(leg.foot.x - _target.x, leg.foot.z - _target.z);
    this.landingSpot(leg, 0, S, D, _land);
    const left = lag > 0.75 * S + 0.06 && leg.foot.distanceTo(_land) > 0.3 * S;
    const strained = left || this.reach(leg, leg.foot) > STRAIN_REACH;
    const early = fract(leg.p) < D;          // still in its stance
    if (early && !skipped && !strained) return;
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start: leg.p, end: early ? leg.p + (1 - D) : Math.floor(leg.p) + 1 };
    if (strained && early) stats.forcedSteps++;
  }

  /**
   * A swinging foot follows its arc toward the landing spot, and plants when its swing is done; a foot
   * with no foothold to come down on is not set down but swings again, held up, until the body has
   * carried it to one, each such swing counted.
   */
  private swing(leg: Leg, swinging: Swinging, S: number, D: number, swingH: number, stats: BugStats): void {
    const ground = this.body.ground;
    let sw = swinging;
    const foothold = this.landingSpot(leg, Math.max(sw.end - leg.p, 0), S, D, _target);
    if (leg.p >= sw.end && foothold) {
      leg.foot.copy(_target);
      leg.step = { kind: "planted", cycle: Math.floor(sw.end + 1e-9) };
      return;
    }
    if (leg.p >= sw.end) {
      stats.missedFootholds++;
      leg.lift.copy(leg.foot);
      sw = { kind: "swinging", start: leg.p, end: leg.p + RESWING * (1 - D) };
      leg.step = sw;
    }
    // a swing starts at its leg's phase, which only grows, and its end has not been reached: in [0, 1)
    const t = (leg.p - sw.start) / (sw.end - sw.start);
    const clear = this.stepClearance(leg, _target);
    leg.foot.lerpVectors(leg.lift, _target, swingAlong(t));
    this.body.offRocks(leg.foot);
    const arc = clear > 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.5) : swingUp(t);
    const rise = (swingH * legScale(leg.i) + clear) * arc;
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004) + rise;
    // the reach is judged at the lifted height, then the foot is kept off whatever it was pulled over
    this.pullIn(leg, leg.foot, 1);
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004 + rise * 0.5);
  }
}
