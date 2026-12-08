/**
 * The legs' stepping: 28 feet planted and swung in a retrograde metachronal wave (each leg steps a
 * little after the one in front, left and right in antiphase). The intended speed sets how fast the
 * legs step and how long each stride is; a foot its leg can no longer stand on steps early,
 * and the legs on a reared-up front come off the ground and pedal in the air.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { BUG_SCALE, LEG, WALKING, legScale, segS, segWidth } from "./dimensions.js";
import {
  across, ankleInboard, ankleRise, footUp, hipOf, hipOn, keepUnfolded, legReach, placeTarsus, poseLegJudged, stanceUp, type LegPose, type PoseVerdict,
} from "./leg-pose.js";
import type { BugStats } from "./stats.js";
import { SurfaceKind, holdContact, isClimbSurface, newContact, type CastHit, type Contact } from "./surface.js";
import { newPose, poseMatrix } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { fract, held, lerp, wrapHalf } from "./util.js";

export const LAG = 1 / 6.5;              // phase lag per segment: about 6.5 segments per leg wave
const MIN_SWING_TIME = 0.22;             // a swing always finishes this fast, so a stopped animal stands on all feet
const RESWING_MIN_TIME = 3;              // a reswing with no foothold probes calmly instead of vibrating when stopped

/** Stride length at speed v: long strides, as long legs allow. */
export const stride = (v: number): number => (0.78 + 0.42 * clamp((v - 0.8) / 4, 0, 1)) * BUG_SCALE;
/** Duty factor at speed v: the share of a step cycle a foot is planted. */
export const duty = (v: number): number => lerp(0.66, 0.4, clamp((v - 0.4) / 4.4, 0, 1));
/** Hardest push the planted legs give relative to an even stroke (Gait.propulsion). */
export const PROPULSION_MOST = 1.25;
/** Touchdown leads neutral by more than lift-off lags it, so each leg reaches forward and drives past. */
const REACH_BIAS = 0.14;
const STRAIN_REACH = 0.995;              // a planted foot this far out of its reach steps early
const LAND_REACH = 0.96;                 // a step lands no farther out than this, inside the strain
/** Offsets in strides tried when a foot's own spot is no foothold. */
const LANDING_SHIFTS = [0, -0.25, 0.25, -0.5, 0.5] as const;
/**
 * A foothold leaves its leg no more folded than this: the hip-to-ankle distance this share of the way
 * from fully folded (femur minus tibia) to straight (femur plus tibia). Near the fold the knee's
 * direction swings with the slightest movement of the body, so a foot set down there is drawn clear
 * one frame and with its knee in the ground the next (as leg 8 was, landed at 0.0); walking in the
 * open, fewer than one planted leg in a thousand folds tighter than 0.12.
 */
const FOLD_LAND = 0.1;
/** A chosen landing spot stays at least this unfolded through its stance, leaving a margin above FOLD_LAND for body sway. */
const FOLD_PICK = 0.15;
/** Minimum step spacing along a stance sweep, narrower than the thinnest obstacle (0.14 across). */
const STANCE_STEP = 0.1;
/** A foot finding no foothold at the end of its swing swings again over this share of a swing, held up. */
const RESWING = 0.5;
/** A foot stands this far out from the surface along its leg's up, so it is drawn on it, not in it. */
const FOOT_LIFT = 0.004;
/** Swing curve: protraction then claw strike, rising early and coming down steeply. */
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

/** One walking leg's state. */
export interface Leg {
  readonly i: number;
  readonly side: number;
  /** Its phase in step cycles: the fractional part below the duty factor is stance. */
  p: number;
  /** Where it is in its step; only a swing has a start and an end, only a planted foot a cycle. */
  step: Planted | Swinging;
  readonly foot: THREE.Vector3;
  /**
   * What the foot stands on, kept from where it was set down and never set down again to learn it;
   * while it swings, what it is coming down on, as the swing last found its landing spot.
   */
  readonly contact: Contact;
  /** Where the foot lifted off for its current swing. */
  readonly lift: THREE.Vector3;
  readonly knee: THREE.Vector3;
  readonly hip: THREE.Vector3;
  readonly ankle: THREE.Vector3;
  readonly bend: THREE.Vector3;
}

const _pose = newPose(), _aheadPose = newPose(), _aheadMat = new THREE.Matrix4(), _aheadQuat = new THREE.Quaternion();
const _target = new THREE.Vector3(), _try = new THREE.Vector3(), _hip = new THREE.Vector3();
const _d = new THREE.Vector3(), _across = new THREE.Vector3();
/** The up a leg stands by where its spot is posed (neutralFoot) and where its hip will be (hipAhead), and the spot's spread along the ground. */
const _spotUp = new THREE.Vector3(), _aheadUp = new THREE.Vector3();
const _sf = new THREE.Vector3(), _sr = new THREE.Vector3();
/** A swinging leg's hip, its own so the reach measures may write _reachHip meanwhile. */
const _swingHip = new THREE.Vector3(), _stand = new THREE.Vector3(), _preLift = new THREE.Vector3();
/** What a spot being tried, and a spot landingSpot finds for a caller, stand on. */
const _tryContact = newContact(), _spotContact = newContact();
/** The hip reach measures from, its own so no caller depends on reach having written _hip. */
const _reachHip = new THREE.Vector3();
/** Where a foothold being judged, or a raised foot held within reach, poses its leg. */
const _trial: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
/** Whether that pose has femur or tibia in the ground. */
const _verdict: PoseVerdict = { inside: false };

interface DeferredArc { sw: Swinging | null; readonly target: THREE.Vector3; swingH: number }

export class Gait {
  private readonly body: Body;
  readonly legs: Leg[] = [];
  /**
   * The shift (of LANDING_SHIFTS) each swing found a foothold at on its first step, which it aims at
   * until touchdown (swing). Keyed by the swing itself, so a new swing is judged afresh.
   */
  private readonly aims = new WeakMap<Swinging, number>();
  /** Swings created after a missed foothold, held calmly aloft until a standable spot appears. */
  private readonly reswings = new WeakSet<Swinging>();
  /** Per-leg deferred swing arc state for intermediate sub-steps whose visual foot pose is unseen (fff7b690). */
  private readonly deferred: DeferredArc[] = [];

  /**
   * Every leg standing, wave-ordered, as for a body at rest: each foot where a step p cycles into its
   * stance would have put it down, so a foothold as every landing is.
   *
   * Raises:
   *   Error: NO_FOOTHOLD_AT_START when some leg has no foothold where the body lies.
   */
  constructor(body: Body) {
    this.body = body;
    this.reset();
  }

  /** Plant every leg fresh in resting wave order at the body's current location. */
  reset(): void {
    this.legs.length = 0;
    this.deferred.length = 0;
    const S = stride(0), D = duty(0);
    for (let i = 0; i < WALKING; i++) for (const side of [-1, 1]) {
      const p = fract(-i * LAG + (side < 0 ? 0.5 : 0)) * D * 0.999;
      // set down in the first step cycle, p cycles ago
      const step: Planted = { kind: "planted", cycle: 0 };
      const leg = { i, side, p, step, foot: new THREE.Vector3(), contact: newContact(), lift: new THREE.Vector3(),
        knee: new THREE.Vector3(), hip: new THREE.Vector3(), ankle: new THREE.Vector3(), bend: new THREE.Vector3() };
      if (this.landingShift(leg, -p, S, D, leg.foot, leg.contact) === null) {
        throw new Error(`NO_FOOTHOLD_AT_START: leg ${i} on side ${side} has nowhere within reach to stand clear of the ground`);
      }
      this.legs.push(leg);
      this.deferred.push({ sw: null, target: new THREE.Vector3(), swingH: 0 });
    }
  }

  /** Move every leg by (dx, dz): the world wrapped round under the centipede. */
  shift(dx: number, dz: number): void {
    for (const leg of this.legs) {
      for (const v of [leg.foot, leg.lift, leg.knee, leg.hip, leg.ankle]) { v.x += dx; v.z += dz; }
    }
  }

  /**
   * Where leg (i, side)'s foot rests relative to the body pose at arc length s, off any obstacle: spread
   * out across and along the pose square to the up its legs stand by there (stanceUp), and set on the
   * surface along that up (setDown). Leaves that up in _spotUp, for spotAt to set the spot down again by.
   *
   * Args:
   *   i (number): the segment.
   *   side (number): -1 left, 1 right.
   *   s (number): arc length behind the head.
   *   out (THREE.Vector3): written and returned: standing on the surface, or at its spread where no
   *     surface lies within its leg's reach (past a branch's edge).
   *
   * Returns:
   *   THREE.Vector3: out.
   *
   * Raises:
   *   Error: SURFACE_CAST_INSIDE from the set-down (Body.drop).
   */
  neutralFoot(i: number, side: number, s: number, out: THREE.Vector3, spread = 1): THREE.Vector3 {
    const pose = this.body.trail.pose(s, _pose), up = stanceUp(pose.ground, _spotUp);
    const ls = legScale(i);
    // the longer rear legs spend their extra length reaching back more than out
    const lat = side * (segWidth(i) + LEG.lateral * Math.pow(ls, 0.75) * spread);
    // splayed all round like a spider's: the front legs reach forward, the rear ones far back
    const fwd = lerp(0.55, -0.65, i / (WALKING - 1)) * ls;
    // forward and right along the ground the legs stand by: straight up, the pose's heading in plan
    _sf.copy(pose.fwd).addScaledVector(up, -pose.fwd.dot(up)).normalize();
    _sr.crossVectors(up, _sf);
    out.set(pose.x, pose.y, pose.z).addScaledVector(_sr, lat).addScaledVector(_sf, fwd);
    this.body.offRocks(out, pose);
    this.setDown(i, out, up);
    return out;
  }

  /**
   * Set a foot of leg i at p onto the surface along up, FOOT_LIFT out, the drop running the leg's full
   * reach over and under it (Body.drop), reached for from where its segment's centre now is: a pose
   * ahead of the head runs straight on along its forward, so its centre may lie in a trunk the head
   * has met, but the body's own does not. The surface it stands on (the body's entry, rewritten by its
   * next drop), or null where none lies within that reach (past a branch's edge) and p is left where
   * it was.
   */
  private setDown(i: number, p: THREE.Vector3, up: THREE.Vector3): CastHit | null {
    const hit = this.body.drop(p, up, this.body.seg(i), legReach(i), p);
    if (hit !== null) p.addScaledVector(up, FOOT_LIFT);
    return hit;
  }

  /**
   * The farthest out from the hip, along the ground, a foot at this height can stand: where the ankle
   * the tarsus puts on it (leg-pose.ts) lies at 97% of femur plus tibia from the hip. Height and along
   * the ground are by the leg's up.
   */
  private farthest(leg: Leg, hip: THREE.Vector3, foot: THREE.Vector3, up: THREE.Vector3): number {
    const ab = 0.97 * legReach(leg.i), dy = foot.dot(up) + ankleRise(leg.i) - hip.dot(up);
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
    return this.reachFrom(leg, hipOf(this.body, leg.i, leg.side, _reachHip), footUp(leg.contact, this.body.stance(leg.i), _stand), foot);
  }

  /**
   * How far out a foot sits from a hip, as a share of the farthest the leg standing by `up` can reach
   * from there: for a foothold, the up its tarsus stands by on it (footUp), so a foot on a face across
   * its segment's is measured off that face.
   */
  private reachFrom(leg: Leg, hip: THREE.Vector3, up: THREE.Vector3, foot: THREE.Vector3): number {
    return across(hip, foot, up, _across).length() / this.farthest(leg, hip, foot, up);
  }

  /** Where the leg's hip will be once its segment has gone `ahead` farther along its path, and the up its legs will stand by there. */
  private hipAhead(leg: Leg, ahead: number, out: THREE.Vector3, up: THREE.Vector3): THREE.Vector3 {
    const pose = this.body.trail.pose(segS(leg.i) - ahead, _aheadPose);
    stanceUp(pose.ground, up);
    poseMatrix(pose, _aheadMat, _aheadQuat);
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
    const hip = hipOf(this.body, leg.i, leg.side, _reachHip), up = this.body.stance(leg.i);
    const out = across(hip, foot, up, _across), most = this.farthest(leg, hip, foot, up) * limit;
    // the share of the way out from the hip it keeps: all of it within the limit
    const keep = Math.min(1, most / out.length());
    foot.addScaledVector(out, -(1 - keep));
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
    return this.landingShift(leg, remaining, S, D, out, _spotContact) !== null;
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
   *   contact (Contact): written: what the foothold stands on; when none is one, what the leg's own
   *     spot stands on, where it is on a surface, else left as it was.
   *
   * Returns:
   *   number | null: the shift, in strides, of the foothold written to out, or null when none of the
   *   spots is one (see standable) and out holds the leg's own spot.
   */
  landingShift(leg: Leg, remaining: number, S: number, D: number, out: THREE.Vector3, contact: Contact): number | null {
    for (const shift of LANDING_SHIFTS) {
      if (this.spotAt(leg, remaining, S, D, shift, _try, _tryContact) && this.standableThrough(leg, remaining, S, D, _try, _tryContact)) {
        out.copy(_try);
        holdContact(_tryContact, contact);
        return shift;
      }
    }
    this.spotAt(leg, remaining, S, D, 0, out, contact);
    return null;
  }

  /**
   * Where the spot `shift` strides along the body lies for a foot coming down `remaining` step cycles
   * from now: ahead of its neutral spot by what the body covers meanwhile and the reach bias, drawn in
   * to LAND_REACH, off the rocks and on the surface. Its position, and whether it is on the surface: no
   * surface within its leg's reach of it (past a branch's edge) is no foothold; whether one that is
   * on the surface is a foothold is standableThrough's question. What it stands on is written to
   * contact.
   */
  private spotAt(leg: Leg, remaining: number, S: number, D: number, shift: number, out: THREE.Vector3, contact: Contact): boolean {
    const s = segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS) + shift * S;
    for (const spread of [1, 0.4, 0.15]) {
      this.neutralFoot(leg.i, leg.side, s, out, spread);
      this.pullIn(leg, out, LAND_REACH);
      const hit = this.setDown(leg.i, out, _spotUp);
      if (hit !== null) {
        holdContact(hit, contact);
        return true;
      }
    }
    // On a skinny upper twig narrower than the downward drop spread, cast inward from outside the
    // twig toward the spine's core to grip its side or underside bark.
    const reach = legReach(leg.i);
    this.neutralFoot(leg.i, leg.side, s, out, 0.65);
    for (const depth of [0.35 * reach, 0.6 * reach]) {
      const hit = this.body.wrap(out, _pose, _spotUp, depth, out);
      if (hit !== null) {
        out.x += hit.nx * FOOT_LIFT;
        out.y += hit.ny * FOOT_LIFT;
        out.z += hit.nz * FOOT_LIFT;
        holdContact(hit, contact);
        return true;
      }
    }
    return false;
  }

  /**
   * Whether the leg can stand with its foot here as the body now lies: within the reach a planted
   * foot keeps (the push off a rock can carry a spot drawn in to LAND_REACH back out past it), not
   * folded tighter than FOLD_LAND, and posed on it as it is drawn, with no part of femur or tibia in
   * soil, stone or a boulder.
   */
  standable(leg: Leg, foot: THREE.Vector3): boolean {
    return this.standableFrom(leg, hipOf(this.body, leg.i, leg.side, _hip), this.body.stance(leg.i), foot, leg.contact, FOLD_LAND);
  }

  /**
   * Whether a foot set down here `remaining` step cycles from now stays a foothold through its stance:
   * standable from where its hip will be at touchdown, every STANCE_STEP along the hip's path from
   * there, and where the stance ends S·D along it, D cycles later (the body rides its own path, so
   * each is known).
   */
  private standableThrough(leg: Leg, remaining: number, S: number, D: number, foot: THREE.Vector3, contact: Contact): boolean {
    const start = S * remaining, stance = S * D;
    for (let a = 0; ; a += STANCE_STEP) {
      const at = Math.min(a, stance);
      if (!this.standableFrom(leg, this.hipAhead(leg, start + at, _hip, _aheadUp), _aheadUp, foot, contact, FOLD_PICK)) return false;
      if (at === stance) return true;
    }
  }

  /**
   * Whether the leg can stand with its foot here, on `contact`, from a hip where it lies or will lie,
   * standing by `up` with its tarsus standing by what the foot is on (standable, footUp).
   */
  private standableFrom(leg: Leg, hip: THREE.Vector3, up: THREE.Vector3, foot: THREE.Vector3, contact: Contact, minFold: number): boolean {
    const stand = footUp(contact, up, _stand);
    if (this.reachFrom(leg, hip, stand, foot) > STRAIN_REACH) return false;
    const ls = legScale(leg.i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const dist = poseLegJudged(this.body, leg.i, hip, foot, up, stand, _trial, _verdict);
    if ((dist - folded) / (a + b - folded) < minFold) return false;
    return !_verdict.inside;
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
    return n === 0 ? 0 : clamp(sum / n, 0, PROPULSION_MOST) * Math.min(1, n / 8);
  }

  /**
   * Hold a raised foot within what its leg reaches from the hip: the ankle the tarsus puts on it (as
   * the skeleton places it) no farther than 97% of femur plus tibia, the foot moved straight toward
   * the hip by any excess. A swinging foot heading for a spot up a trunk that its hip will reach only
   * by touchdown can stand higher over the hip than any pull along the ground brings in.
   */
  private keepReachable(leg: Leg, hip: THREE.Vector3, up: THREE.Vector3, foot: THREE.Vector3): void {
    placeTarsus(leg.i, hip, foot, footUp(leg.contact, up, _stand), _trial);
    const ankle = _trial.ankle, max = 0.97 * legReach(leg.i), d = ankle.distanceTo(hip);
    if (d > max) foot.add(_d.subVectors(hip, ankle).multiplyScalar((d - max) / d));
  }

  /**
   * How far the highest surface between a swinging foot's lift-off point and its target rises, along
   * the leg's up, over the straight line joining them, so the arc clears the edge of a stone it steps
   * onto or off.
   */
  private stepClearance(leg: Leg, target: THREE.Vector3, up: THREE.Vector3): number {
    let m = 0;
    const reach = legReach(leg.i);
    for (let k = 1; k < 5; k++) {
      _d.lerpVectors(leg.lift, target, k / 5);
      m = Math.max(m, this.body.liftOver(_d, up, reach, 0.01));
    }
    return m;
  }

  /**
   * Materialize any deferred swinging foot arc whose swing could finish in the upcoming sub-step
   * (`dt`, `freq`, `D`), while the trail and body poses still match the sub-step that deferred it.
   * A swing ending with no foothold reads `leg.foot` to set `leg.lift` for its reswing (fff7b690).
   */
  catchUpSwings(dt: number, freq: number, D: number): void {
    const maxDp = Math.max(freq * dt * 1.45, (dt * (1 - D)) / MIN_SWING_TIME) + 1e-12;
    for (let k = 0; k < this.legs.length; k++) {
      const d = held(this.deferred[k], k, this.deferred.length);
      if (d.sw === null) continue;
      const leg = held(this.legs[k], k, this.legs.length);
      if (leg.p + maxDp >= d.sw.end) {
        this.placeSwingArc(leg, d.sw, d.target, d.swingH);
        d.sw = null;
      }
    }
  }

  /**
   * Step every leg on by one frame.
   *
   * Args:
   *   dt (number): the frame's length.
   *   phi (number): the gait clock, in step cycles.
   *   dPhi (number): how far the gait clock advanced this frame.
   *   v (number): the body's speed.
   *   S (number): the stride.
   *   D (number): the duty factor.
   *   stats (BugStats): where forced steps and missed footholds are counted.
   *   deferArc (boolean): when true (intermediate sub-steps), defer the unseen swing arc placement.
   */
  update(dt: number, phi: number, dPhi: number, v: number, S: number, D: number, stats: BugStats, deferArc = false): void {
    const swingH = (0.06 + 0.03 * clamp(v / 3, 0, 1)) * BUG_SCALE;
    for (let k = 0; k < this.legs.length; k++) {
      const leg = held(this.legs[k], k, this.legs.length);
      const ideal = phi - leg.i * LAG + (leg.side < 0 ? 0.5 : 0);
      // advance with the gait clock, nudged back into the wave but never brought to a halt
      let dp = dPhi * (1 + clamp(0.9 * wrapHalf(ideal - leg.p), -0.45, 0.45));
      if (leg.step.kind === "swinging") dp = Math.max(dp, (dt * (1 - D)) / (this.reswings.has(leg.step) && !this.aims.has(leg.step) ? RESWING_MIN_TIME : MIN_SWING_TIME));
      leg.p += dp;
      if (leg.step.kind === "planted") this.maybeLift(leg, leg.step, D, stats);
      if (leg.step.kind === "swinging") this.swing(leg, k, leg.step, S, D, swingH, stats, deferArc);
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
  private swing(leg: Leg, legIndex: number, swinging: Swinging, S: number, D: number, swingH: number, stats: BugStats, deferArc: boolean): void {
    const d = held(this.deferred[legIndex], legIndex, this.deferred.length);
    let sw = swinging;
    const remaining = Math.max(sw.end - leg.p, 0), aim = this.aims.get(sw);
    // what the foot comes down on is written to its contact wherever the spot is on a surface
    if (leg.p >= sw.end || aim === undefined) {
      const found = this.landingShift(leg, remaining, S, D, _target, leg.contact);
      if (leg.p >= sw.end && found !== null) {
        d.sw = null;
        leg.foot.copy(_target);
        leg.step = { kind: "planted", cycle: Math.floor(sw.end + 1e-9) };
        return;
      }
      if (leg.p >= sw.end) {
        stats.missedFootholds++;
        leg.lift.copy(leg.foot);
        sw = { kind: "swinging", start: leg.p, end: leg.p + RESWING * (1 - D) };
        this.reswings.add(sw);
        leg.step = sw;
      } else if (found !== null) this.aims.set(sw, found);
    } else this.spotAt(leg, remaining, S, D, aim, _target, leg.contact);
    if (deferArc) {
      d.sw = sw;
      d.target.copy(_target);
      d.swingH = swingH;
      return;
    }
    d.sw = null;
    this.placeSwingArc(leg, sw, _target, swingH);
  }

  /** Place a swinging foot along its clearance arc toward `target` and keep the posed leg out of solids. */
  private placeSwingArc(leg: Leg, sw: Swinging, target: THREE.Vector3, swingH: number): void {
    const up = this.body.stance(leg.i), seg = this.body.seg(leg.i), reach = legReach(leg.i);
    const t = (leg.p - sw.start) / (sw.end - sw.start);
    const clear = this.stepClearance(leg, target, up);
    const holding = this.reswings.has(sw) && !this.aims.has(sw);
    leg.foot.lerpVectors(leg.lift, target, holding ? 0.15 * t : swingAlong(t));
    this.body.offRocks(leg.foot, seg);
    const arc = clear > 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.5) : swingUp(t);
    const rise = holding ? swingH * legScale(leg.i) * 0.75 + clear : (swingH * legScale(leg.i) + clear) * arc;
    leg.foot.addScaledVector(up, this.body.liftOver(leg.foot, up, reach, FOOT_LIFT) + rise);
    const stand = footUp(leg.contact, up, _stand);
    keepUnfolded(leg.i, hipOf(this.body, leg.i, leg.side, _swingHip), leg.foot, target, stand, FOLD_LAND);
    this.pullIn(leg, leg.foot, 1);
    leg.foot.addScaledVector(up, this.body.liftOver(leg.foot, up, reach, FOOT_LIFT + rise * 0.5));
    this.body.keepOut(leg.foot, up, seg, FOOT_LIFT);
    this.keepReachable(leg, _swingHip, up, leg.foot);
    let cramped = across(_swingHip, leg.foot, stand, _across).length() < ankleInboard(leg.i);
    if (cramped || up.y < 1 || this.body.nearRocks.length > 0 || isClimbSurface(leg.contact.kind) || this.body.woodAbout(_swingHip, reach)) {
      _preLift.copy(leg.foot);
      for (let tries = 0; tries < 8; tries++) {
        poseLegJudged(this.body, leg.i, _swingHip, leg.foot, up, stand, _trial, _verdict);
        cramped = across(_swingHip, leg.foot, stand, _across).length() < ankleInboard(leg.i);
        if (!_verdict.inside && !cramped) break;
        leg.foot.addScaledVector(up, 0.08 * BUG_SCALE);
        this.body.keepOut(leg.foot, up, seg, FOOT_LIFT);
        this.keepReachable(leg, _swingHip, up, leg.foot);
      }
      if (_verdict.inside || cramped) {
        leg.contact.kind = SurfaceKind.Soil;
        leg.foot.copy(_preLift);
        keepUnfolded(leg.i, _swingHip, leg.foot, target, up, FOLD_LAND);
        this.body.offRocks(leg.foot, seg);
        this.keepReachable(leg, _swingHip, up, leg.foot);
        for (let pull = 0; pull < 6; pull++) {
          poseLegJudged(this.body, leg.i, _swingHip, leg.foot, up, up, _trial, _verdict);
          if (!_verdict.inside) break;
          leg.foot.lerp(_swingHip, 0.35);
          keepUnfolded(leg.i, _swingHip, leg.foot, target, up, FOLD_LAND);
          this.body.offRocks(leg.foot, seg);
          this.pullIn(leg, leg.foot, 1);
          this.body.keepOut(leg.foot, up, seg, FOOT_LIFT);
          this.keepReachable(leg, _swingHip, up, leg.foot);
        }
      }
    }
  }
}
