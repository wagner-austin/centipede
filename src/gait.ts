/**
 * The legs' stepping: 28 feet planted and swung in a retrograde metachronal wave (each leg steps a
 * little after the one in front, left and right in antiphase). The intended speed sets how fast the
 * legs step and how long each stride is; a foot its leg can no longer stand on steps early,
 * and the legs on a reared-up front come off the ground and pedal in the air.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { LEG, WALKING, legScale, segS, segWidth } from "./dimensions.js";
import { ankleInboard, ankleRise, hipOf, hipOn, keepUnfolded, legInside, placeTarsus, poseLeg, type LegPose } from "./leg-pose.js";
import type { BugStats } from "./stats.js";
import { newPose, poseMatrix } from "./trail.js";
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
/**
 * A landing spot is judged with the leg posed from where its hip will be at touchdown and at least
 * every this far along its path until the stance ends: under the 0.14 across of the thinnest
 * obstacle, a seedling's stem, so no stem the leg sweeps through in its stance lies between two poses.
 */
const STANCE_STEP = 0.1;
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

const _pose = newPose(), _aheadPose = newPose(), _aheadMat = new THREE.Matrix4(), _aheadQuat = new THREE.Quaternion();
const _target = new THREE.Vector3(), _try = new THREE.Vector3(), _hip = new THREE.Vector3();
const _d = new THREE.Vector3();
/** The hip reach measures from, its own so no caller depends on reach having written _hip. */
const _reachHip = new THREE.Vector3();
/** Where a foothold being judged, or a raised foot held within reach, poses its leg. */
const _trial: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };

export class Gait {
  private readonly body: Body;
  readonly legs: Leg[] = [];
  /**
   * The shift (of LANDING_SHIFTS) each swing found a foothold at on its first step, which it aims at
   * until touchdown (swing). Keyed by the swing itself, so a new swing is judged afresh.
   */
  private readonly aims = new WeakMap<Swinging, number>();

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
    return this.reachFrom(leg, hipOf(this.body, leg.i, leg.side, _reachHip), foot);
  }

  /** How far out a foot sits from a hip, as a share of the farthest the leg can reach from there. */
  private reachFrom(leg: Leg, hip: THREE.Vector3, foot: THREE.Vector3): number {
    return Math.hypot(foot.x - hip.x, foot.z - hip.z) / this.farthest(leg, hip, foot);
  }

  /** Where the leg's hip will be once its segment has gone `ahead` farther along its path. */
  private hipAhead(leg: Leg, ahead: number, out: THREE.Vector3): THREE.Vector3 {
    poseMatrix(this.body.trail.pose(segS(leg.i) - ahead, _aheadPose), _aheadMat, _aheadQuat);
    return hipOn(_aheadMat, leg.i, leg.side, out);
  }

  /**
   * Pull a foot past `limit` of its reach straight back toward the hip to that share, and keep it off
   * the boulders within that share (a push off a boulder's centre past it goes round the boulder's
   * edge instead, offRocksWithin).
   *
   * Args:
   *   leg (Leg): the leg.
   *   foot (THREE.Vector3): the foot, moved.
   *   limit (number): the share of its reach it may sit at.
   */
  private pullIn(leg: Leg, foot: THREE.Vector3, limit: number): void {
    const hip = hipOf(this.body, leg.i, leg.side, _reachHip);
    const hx = foot.x - hip.x, hz = foot.z - hip.z, most = this.farthest(leg, hip, foot) * limit;
    // the share of the way out from the hip it keeps: all of it within the limit
    const keep = Math.min(1, most / Math.hypot(hx, hz));
    foot.x -= hx * (1 - keep);
    foot.z -= hz * (1 - keep);
    this.body.offRocksWithin(foot, hip, most);
  }

  /**
   * Whether landingShift finds a foothold for leg, written to out as it writes it.
   *
   * Args:
   *   leg (Leg): the leg.
   *   remaining (number): step cycles before touchdown.
   *   S (number): the stride.
   *   D (number): the duty factor.
   *   out (THREE.Vector3): written as landingShift writes it.
   *
   * Returns:
   *   boolean: whether out is a foothold.
   */
  landingSpot(leg: Leg, remaining: number, S: number, D: number, out: THREE.Vector3): boolean {
    return this.landingShift(leg, remaining, S, D, out) !== null;
  }

  /**
   * Where a swinging foot comes down, `remaining` step cycles before touchdown: ahead of its neutral
   * spot by what the body will cover meanwhile plus the reach bias, off the rocks, and a margin
   * inside the reach that makes a planted foot step again (or a still body whose landing spot is out
   * of reach would set the foot down and pick it straight back up).
   *
   * A rock covering that spot pushes it to the rock's edge, which beside a hugged rock can lie in under
   * the hip, where the folded leg's knee is forced out into whatever rises there; so each spot is
   * judged through the stance it would carry (standableThrough), and the foot comes down at the first
   * of its own spot and the spots along the body (LANDING_SHIFTS) that stays a foothold throughout. A
   * spot judged only as the body lies, or only at touchdown and lift-off, would fold as the hip passes
   * over it or sweep the leg through a stem mid-stance, where a planted foot that is no longer a
   * foothold must step again (maybeLift).
   *
   * This is the one full search a swing runs: on its first step, choosing the shift it aims at, and at
   * touchdown, deciding where it lands (swing).
   *
   * Args:
   *   leg (Leg): the leg.
   *   remaining (number): step cycles before touchdown.
   *   S (number): the stride.
   *   D (number): the duty factor.
   *   out (THREE.Vector3): written: the foothold, or when none of the spots is one, the leg's own spot.
   *
   * Returns:
   *   number | null: the shift, in strides, of the foothold written to out, or null when none of the
   *   spots is one (see standable) and out holds the leg's own spot.
   */
  landingShift(leg: Leg, remaining: number, S: number, D: number, out: THREE.Vector3): number | null {
    for (const shift of LANDING_SHIFTS) {
      if (this.standableThrough(leg, remaining, S, D, this.spotAt(leg, remaining, S, D, shift, _try))) {
        out.copy(_try);
        return shift;
      }
    }
    this.spotAt(leg, remaining, S, D, 0, out);
    return null;
  }

  /**
   * Where the spot `shift` strides along the body lies for a foot coming down `remaining` step cycles
   * from now: ahead of its neutral spot by what the body covers meanwhile and the reach bias, drawn in
   * to LAND_REACH, off the rocks and on the surface. Its position alone: whether it is a foothold is
   * standableThrough's question.
   */
  private spotAt(leg: Leg, remaining: number, S: number, D: number, shift: number, out: THREE.Vector3): THREE.Vector3 {
    const s = segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS) + shift * S;
    this.neutralFoot(leg.i, leg.side, s, out);
    this.pullIn(leg, out, LAND_REACH);
    out.y = this.body.ground.surface(out.x, out.z) + 0.004;
    return out;
  }

  /**
   * Whether the leg can stand with its foot here as the body now lies: within the reach a planted
   * foot keeps (the push off a rock can carry a spot drawn in to LAND_REACH back out past it), not
   * folded tighter than FOLD_LAND, and posed on it as it is drawn, with no part of femur or tibia in
   * soil, stone or a boulder.
   */
  standable(leg: Leg, foot: THREE.Vector3): boolean {
    return this.standableFrom(leg, hipOf(this.body, leg.i, leg.side, _hip), foot);
  }

  /**
   * Whether a foot set down here `remaining` step cycles from now stays a foothold through its stance:
   * standable from where its hip will be at touchdown, every STANCE_STEP along the hip's path from
   * there, and where the stance ends S·D along it, D cycles later (the body rides its own path, so
   * each is known).
   */
  private standableThrough(leg: Leg, remaining: number, S: number, D: number, foot: THREE.Vector3): boolean {
    const start = S * remaining, stance = S * D;
    for (let a = 0; ; a += STANCE_STEP) {
      const at = Math.min(a, stance);
      if (!this.standableFrom(leg, this.hipAhead(leg, start + at, _hip), foot)) return false;
      if (at === stance) return true;
    }
  }

  /** Whether the leg can stand with its foot here from a hip where it lies or will lie (standable). */
  private standableFrom(leg: Leg, hip: THREE.Vector3, foot: THREE.Vector3): boolean {
    if (this.reachFrom(leg, hip, foot) > STRAIN_REACH) return false;
    const ls = legScale(leg.i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const dist = poseLeg(this.body, leg.i, hip, foot, _trial);
    if ((dist - folded) / (a + b - folded) < FOLD_LAND) return false;
    return !legInside(this.body, hip, _trial.knee, _trial.ankle);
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
      if (leg.step.kind === "planted") this.maybeLift(leg, leg.step, D, stats);
      if (leg.step.kind === "swinging") this.swing(leg, leg.step, S, D, swingH, stats);
    }
  }

  /**
   * A planted leg lifts at the end of its stance, or early when it is no longer a foothold
   * (standable: stretched past STRAIN_REACH, folded tighter than FOLD_LAND, or drawn into soil, stone
   * or a boulder), as a cramped foot whose knee the body's motion forces into the ground, or one a
   * sharp turn drags out to the edge of its reach. A leg that still stands keeps its stance however
   * far its neutral spot or a fresh landing spot has moved: pushed off a boulder, either jumps to the
   * boulder's far side as the body passes its centre, which is no strain on the leg that stands.
   */
  private maybeLift(leg: Leg, planted: Planted, D: number, stats: BugStats): void {
    const skipped = Math.floor(leg.p) > planted.cycle;
    const early = fract(leg.p) < D;      // still in its stance
    // only a foot still in its stance is strained: one past it lifts anyway
    const strained = early && !this.standable(leg, leg.foot);
    if (early && !skipped && !strained) return;
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start: leg.p, end: early ? leg.p + (1 - D) : Math.floor(leg.p) + 1 };
    if (strained) stats.forcedSteps++;
  }

  /**
   * A swinging foot follows its arc toward the landing spot, and plants when its swing is done; a foot
   * with no foothold to come down on is not set down but swings again, held up, until the body has
   * carried it to one, each such swing counted.
   *
   * The full search (landingShift), which judges each spot through the whole stance it would carry,
   * runs on a swing's first step and at touchdown, where its answer decides where the foot lands.
   * Between them the arc only needs somewhere to head for, so it aims at the spot of the shift the
   * first search chose, moved on with the body; a swing that found no foothold searches every step
   * until it does. Searching every step cost each swinging leg the search three times a frame at
   * TEMPO 3, most of the walking frame (board task a77014ca).
   */
  private swing(leg: Leg, swinging: Swinging, S: number, D: number, swingH: number, stats: BugStats): void {
    const ground = this.body.ground;
    let sw = swinging;
    const remaining = Math.max(sw.end - leg.p, 0), aim = this.aims.get(sw);
    if (leg.p >= sw.end || aim === undefined) {
      const found = this.landingShift(leg, remaining, S, D, _target);
      if (leg.p >= sw.end && found !== null) {
        leg.foot.copy(_target);
        leg.step = { kind: "planted", cycle: Math.floor(sw.end + 1e-9) };
        return;
      }
      if (leg.p >= sw.end) {
        stats.missedFootholds++;
        leg.lift.copy(leg.foot);
        sw = { kind: "swinging", start: leg.p, end: leg.p + RESWING * (1 - D) };
        leg.step = sw;
      } else if (found !== null) this.aims.set(sw, found);
    } else this.spotAt(leg, remaining, S, D, aim, _target);
    // a swing starts at its leg's phase, which only grows, and its end has not been reached: in [0, 1)
    const t = (leg.p - sw.start) / (sw.end - sw.start);
    const clear = this.stepClearance(leg, _target);
    leg.foot.lerpVectors(leg.lift, _target, swingAlong(t));
    this.body.offRocks(leg.foot);
    const arc = clear > 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.5) : swingUp(t);
    const rise = (swingH * legScale(leg.i) + clear) * arc;
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004) + rise;
    // the reach is judged at the lifted height: the foot held out from the hip no nearer than folds the
    // leg tighter than a landing may (keepUnfolded), then within its reach, then kept off whatever
    // either moved it over
    keepUnfolded(leg.i, hipOf(this.body, leg.i, leg.side, _reachHip), leg.foot, _target, FOLD_LAND);
    this.pullIn(leg, leg.foot, 1);
    leg.foot.y = Math.max(leg.foot.y, ground.surface(leg.foot.x, leg.foot.z) + 0.004 + rise * 0.5);
  }
}
