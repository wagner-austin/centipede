/**
 * A walking leg's pose from its hip to its foothold, the one geometry both the drawing (skeleton.ts)
 * and the choice of where a foot comes down (gait.ts) use: the hip on its segment, the tarsus sloping
 * down and out to the claw, femur and tibia by two-bone inverse kinematics with the knee held high
 * like a spider's, and whether any of the leg dips into soil, stone or a boulder.
 *
 * Up and along the ground are the leg's stance (stanceUp), not the world's: the vertical while its
 * segment stands on ground it could stand on, the bark's way out where it climbs (board task 389b1076).
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { BODY, BUG_SCALE, LEG, legScale, segWidth } from "./dimensions.js";
import { clamp } from "./overlay/CursorState.js";
import { FLOOR_UP, isClimbSurface, type Contact } from "./surface.js";

export const UP = new THREE.Vector3(0, 1, 0);
/** How far from upright the steepest ground a leg stands on by the vertical leans: atan(ROOT_SLOPE_MAX). */
const STAND_TILT = Math.acos(FLOOR_UP);
const _axis = new THREE.Vector3(), _face = new THREE.Vector3();

/**
 * Which way is up for the legs of a segment whose pose's up is `up`: the vertical while the segment
 * lies no steeper than the floor's steepest standable ground (up.y at least FLOOR_UP), so the legs
 * stand by gravity there; turned from the vertical toward the segment's up as it steepens, reaching
 * it on vertical bark (linearly in the angle from upright, from STAND_TILT to a right angle); and the
 * segment's own up past vertical, on undersides. Continuous in `up`, and its axis (the vertical
 * across up) is never degenerate where it turns.
 *
 * Args:
 *   up (THREE.Vector3): the segment's unit up.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out, a unit vector.
 */
export function stanceUp(up: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  if (up.y >= FLOOR_UP) return out.copy(UP);
  if (up.y <= 0) return out.copy(up);
  const turn = (Math.PI / 2) * (Math.acos(up.y) - STAND_TILT) / (Math.PI / 2 - STAND_TILT);
  return out.copy(UP).applyAxisAngle(_axis.crossVectors(UP, up).normalize(), turn);
}

/**
 * The up a leg's tarsus stands by on its foothold: on bark, the stance of the face the foot stands on
 * (stanceUp of the contact's way out), so the ankle rises off that face; on soil and stone, the
 * leg's own stance. A foot beside a crease stands on the face across its segment's, whose stance
 * would lift its ankle along that face, out past the leg's reach (board task 389b1076). Walkable
 * bark, which the floor's feet stand on, has a stance of UP, as the floor's segments do.
 *
 * Args:
 *   contact (Contact): what the foot stands on, held from its drop.
 *   stance (THREE.Vector3): the leg's unit stance (stanceUp of its segment).
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out, a unit vector.
 */
export function footUp(contact: Contact, stance: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  if (!isClimbSurface(contact.kind)) return out.copy(stance);
  return stanceUp(_face.set(contact.nx, contact.ny, contact.nz), out);
}

/**
 * The part of `to` less `from` square to `up`: how far along the ground a point lies from another, as
 * a leg standing by `up` measures it. Straight up it is exactly (dx, 0, dz).
 *
 * Args:
 *   from (THREE.Vector3): where it is measured from.
 *   to (THREE.Vector3): where it is measured to.
 *   up (THREE.Vector3): the unit up.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
export function across(from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.subVectors(to, from);
  return out.addScaledVector(up, -out.dot(up));
}
/**
 * The tarsus runs from the ankle down and out to the foothold at this slope (outward per unit up);
 * its share of height and of horizontal reach follow from it.
 */
export const TARSUS_SLOPE = 0.9;
/** The tarsus's lower end sits this far above the claw's foothold and this far out beyond it. */
const CLAW_LIFT = 0.02 * BUG_SCALE, CLAW_OUT = 0.006 * BUG_SCALE;
const TARSUS_UP = 1 / Math.hypot(TARSUS_SLOPE, 1), TARSUS_IN = TARSUS_SLOPE / Math.hypot(TARSUS_SLOPE, 1);

/** Leg i's femur plus tibia: the farthest its ankle can stand from its hip. */
export const legReach = (i: number): number => (LEG.femur + LEG.tibia) * legScale(i);

/** How far above its foothold placeTarsus puts leg i's ankle. */
export const ankleRise = (i: number): number => CLAW_LIFT + TARSUS_UP * LEG.tarsus * legScale(i);

/** How far in from its foothold toward the hip, along the ground, placeTarsus puts leg i's ankle. */
export const ankleInboard = (i: number): number => TARSUS_IN * LEG.tarsus * legScale(i) - CLAW_OUT;
/**
 * How strongly the knee is pulled up against out, tried in turn until the leg clears the ground. The
 * knee lies in the leg's upright plane, so a pull only chooses which side of hip-to-ankle it bends
 * to: up and out for any leg but a steep one, and for a leg rising at less than atan(1 / 1.2) from
 * upright, out and down unless that dips into the ground, when the stronger pull bends it up and in,
 * provided the leg leans more than atan(1 / 5) from upright.
 */
const KNEE_UP = [1.2, 5] as const;
/** The first pull, the knee's bend where it clears. */
const [HIGH] = KNEE_UP;
/**
 * Where neither pull clears the ground, the knee turned about hip-to-ankle from the first pull's
 * bend, nearest first: a twelfth of a half turn apart, out to two thirds of one each way. A swing
 * lifting a foot beside a trunk, or tucking one under a segment tilted up onto it, puts each pull's
 * knee into the bark or the soil, and a turn of a quarter to two thirds of a half turn clears it
 * (board task 389b1076, measured on the climb straight ahead from the start).
 */
const KNEE_TURNS = Array.from({ length: 16 }, (_, n) => (n % 2 === 0 ? 1 : -1) * Math.floor(n / 2 + 1) * (Math.PI / 12));
/** Where along femur and tibia a leg is tested against the ground: every point measure.ts holds out of it, and the femur's middle. */
const ALONG = [0.35, 0.5, 0.7, 1] as const;

/** Where a pose is written: the knee and ankle, and the tarsus's outward direction and lower end for drawing it. */
export interface LegPose {
  readonly knee: THREE.Vector3;
  readonly ankle: THREE.Vector3;
  readonly out: THREE.Vector3;
  readonly tipEnd: THREE.Vector3;
}

const _lv = new THREE.Vector3(), _d = new THREE.Vector3(), _pole = new THREE.Vector3(), _bend = new THREE.Vector3();
const _turn = new THREE.Quaternion(), _sf = new THREE.Vector3(), _sideOut = new THREE.Vector3(), _sideRef = new THREE.Vector3();

/**
 * Where leg (i, side)'s hip is, on its segment as the body now lies.
 *
 * Args:
 *   body (Body): the trunk's poses.
 *   i (number): the segment.
 *   side (number): -1 left, 1 right.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
export function hipOf(body: Body, i: number, side: number, out: THREE.Vector3): THREE.Vector3 {
  return hipOn(body.segMat(i), i, side, out);
}

/**
 * Where leg (i, side)'s hip is on segment i posed by a matrix: as it lies now (hipOf), or where it
 * will lie farther along its path.
 *
 * Args:
 *   segMat (THREE.Matrix4): the segment's pose.
 *   i (number): the segment.
 *   side (number): -1 left, 1 right.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
export function hipOn(segMat: THREE.Matrix4, i: number, side: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * segWidth(i) * 0.9, BODY.hipY, 0).applyMatrix4(segMat);
}

/** Whether the femur (hip to knee) or tibia (knee to ankle) dips into soil, stone or a boulder anywhere it is tested. */
export function legInside(body: Body, hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): boolean {
  // every point tested lies on the femur or the tibia, so no farther from the knee than the longer of
  // them: where no wood may come that near the knee, none of the points is asked about the wood, and
  // one at or over the highest the floor stands that near it is asked about the wood alone
  const about = Math.max(knee.distanceTo(hip), knee.distanceTo(ankle));
  const wood = body.woodAbout(knee, about), floor = body.floorAbout(knee, about);
  return ALONG.some(f => body.underBy(_lv.lerpVectors(hip, knee, f), floor, wood) || body.underBy(_lv.lerpVectors(knee, ankle, f), floor, wood));
}

/**
 * Place leg i's tarsus on a foothold: its outward direction from the hip, its lower end just above
 * the claw, and the ankle where the tarsus sloping up and in from there puts it.
 *
 * Args:
 *   i (number): the segment, which sets the tarsus's length.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foothold.
 *   up (THREE.Vector3): the up the tarsus stands by on it (footUp).
 *   pose (LegPose): its out, tipEnd and ankle written.
 */
export function placeTarsus(i: number, hip: THREE.Vector3, foot: THREE.Vector3, up: THREE.Vector3, pose: LegPose): void {
  const { ankle, out, tipEnd } = pose;
  across(hip, foot, up, out).normalize();
  tipEnd.copy(foot).addScaledVector(up, CLAW_LIFT).addScaledVector(out, CLAW_OUT);
  // the tarsus slopes down and outward to the claw, so the ankle sits above and inboard of the foot
  ankle.copy(foot).addScaledVector(up, ankleRise(i)).addScaledVector(out, -ankleInboard(i));
}

/**
 * The least distance from its hip at which leg i's ankle may stand `up` above the hip: `fold` of the
 * way from fully folded (femur minus tibia) to straight, and, for an ankle above the hip, no nearer
 * than puts the femur at a right angle to the hip-to-ankle line. The tibia is the longer bone, so an
 * ankle nearer than that, sqrt(tibia^2 - femur^2) by the law of cosines, has the femur pointing back
 * away from it, which for an ankle above the hip is down toward the ground, whichever way the knee
 * turns about that line (board task 94125c22).
 *
 * Args:
 *   i (number): the segment, which sets the leg's size.
 *   up (number): how far the ankle stands above the hip.
 *   fold (number): the least share of the way from folded to straight the leg may be.
 *
 * Returns:
 *   number: the distance.
 */
export function unfoldedReach(i: number, up: number, fold: number): number {
  const ls = legScale(i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
  // the right angle binds only an ankle above the hip, whose sign is 1; level or below, it is no limit
  return Math.max(folded + fold * (a + b - folded), Math.sign(up) * Math.sqrt(b * b - a * a));
}

/**
 * Keep a swinging foot on its leg's own lateral side of the hip and unfolded past `fold` so a
 * sharp inside-curve turn or obstacle push-off cannot nudge the foot across the spine and let
 * keepUnfolded catapult the leg onto the opposite side (board task bcabb3b2).
 */
export function keepOnSideUnfolded(
  i: number, side: number, hip: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3,
  stand: THREE.Vector3, foot: THREE.Vector3, fold: number,
): void {
  _sf.copy(fwd).addScaledVector(up, -fwd.dot(up)).normalize();
  _sideOut.crossVectors(up, _sf).multiplyScalar(side);
  const minSide = ankleInboard(i);
  const sideDot = across(hip, foot, up, _lv).dot(_sideOut);
  if (sideDot < minSide) foot.addScaledVector(_sideOut, minSide - sideDot);
  keepUnfolded(i, hip, foot, _sideRef.copy(hip).add(_sideOut), stand, fold);
}

/**
 * Push a foot that would put leg i's ankle nearer its hip than unfoldedReach allows, or across the hip
 * from the foot, straight out from the hip, along the ground, until the ankle stands on the foot's side
 * that far from the hip, or straight over the hip where that is already far enough. A swing from a lift
 * point to a landing spot on the far side of the hip, as a sharp turn sets one, carries its foot that
 * close early in the swing, still low, with the ankle almost straight over the hip (board task
 * 94125c22). The ankle stands where placeTarsus puts it, ankleRise above the foot and ankleInboard in
 * toward the hip, so the foot's distance from the hip fixes the ankle's. A foot right under the hip has
 * no outward direction, so it goes out toward the given point; a foot already far enough out keeps its
 * place, rewritten to within rounding.
 *
 * Args:
 *   i (number): the segment, which sets the leg's size.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foot, moved along the ground, its height along `up` kept.
 *   toward (THREE.Vector3): which way out a foot right under the hip goes: toward this point.
 *   up (THREE.Vector3): the leg's stance (stanceUp).
 *   fold (number): the least share of the way from folded to straight the leg may be.
 */
export function keepUnfolded(i: number, hip: THREE.Vector3, foot: THREE.Vector3, toward: THREE.Vector3, up: THREE.Vector3, fold: number): void {
  const rise = foot.dot(up) + ankleRise(i) - hip.dot(up), least = unfoldedReach(i, rise, fold);
  const r = across(hip, foot, up, _lv).length();
  // how far out along the ground the foot must lie for its ankle to stand `least` from the hip; an
  // ankle standing at least that far straight above the hip needs only the tarsus's own lean out
  const out = ankleInboard(i) + Math.sqrt(Math.max(0, least * least - rise * rise));
  // a foot right under the hip goes out toward the given point, from where it is
  if (r === 0) across(foot, toward, up, _lv);
  // moved only along the ground, so its height is kept; a foot already that far out keeps its
  // distance, so stays where it is
  foot.addScaledVector(_lv, (Math.max(r, out) - r) / _lv.length());
}

/** What poseLeg judged last: whether its last bend's leg was in the ground, and the ankle it was judged with. */
const _tested = { inside: false, ankle: new THREE.Vector3() };

/**
 * Pose leg i from its hip onto a foothold: the tarsus placed (placeTarsus), then the knee by two-bone
 * IK, held high over the body, and on a steep leg bent the other way where that would put femur or
 * tibia into the ground (KNEE_UP), or turned about hip-to-ankle where both would (KNEE_TURNS); an
 * ankle past femur plus tibia is drawn in to their reach.
 *
 * Args:
 *   body (Body): the ground and boulders the leg is kept out of.
 *   i (number): the segment, which sets the leg's size.
 *   hip (THREE.Vector3): the hip.
 *   foot (THREE.Vector3): the foothold.
 *   up (THREE.Vector3): the leg's stance (stanceUp), which the knee is held high along.
 *   stand (THREE.Vector3): the up the tarsus stands by on the foothold (footUp).
 *   pose (LegPose): written.
 *
 * Returns:
 *   number: how far the tarsus put the ankle from the hip, before any drawing in, to compare with
 *     femur plus tibia.
 */
export function poseLeg(body: Body, i: number, hip: THREE.Vector3, foot: THREE.Vector3, up: THREE.Vector3, stand: THREE.Vector3, pose: LegPose): number {
  const ls = legScale(i), { knee, ankle, out } = pose;
  placeTarsus(i, hip, foot, stand, pose);
  const a = LEG.femur * ls, b = LEG.tibia * ls;
  _d.subVectors(ankle, hip);
  const dist = _d.length();
  const dc = clamp(dist, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  _d.divideScalar(dist);
  const cosA = (a * a + dc * dc - b * b) / (2 * a * dc);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const placed = (bend: THREE.Vector3): boolean => {
    knee.copy(hip).addScaledVector(_d, a * cosA).addScaledVector(bend, a * sinA);
    _tested.inside = legInside(body, hip, knee, ankle);
    return !_tested.inside;
  };
  const pulled = (upward: number): THREE.Vector3 => {
    _pole.copy(up).multiplyScalar(upward).add(out);
    return _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
  };
  // knees high over the body, a spider's stance; where a steep leg's knee would put the femur or tibia
  // into the ground, it is bent the other way (KNEE_UP), and where both would, turned from the first
  // bend until it clears (KNEE_TURNS); where nothing clears, held as the first bend holds it
  if (!KNEE_UP.some(upward => placed(pulled(upward)))) {
    _bend.copy(pulled(HIGH));
    if (!KNEE_TURNS.some(turn => placed(_pole.copy(_bend).applyQuaternion(_turn.setFromAxisAngle(_d, turn))))) placed(_bend);
  }
  // an ankle past femur plus tibia is drawn in to their reach; the last bend was judged with it as it
  // stood before
  _tested.ankle.copy(ankle);
  ankle.copy(hip).addScaledVector(_d, Math.min(dist, a + b));
  return dist;
}

/** Whether a posed leg has femur or tibia in the ground. */
export interface PoseVerdict { inside: boolean }

/**
 * poseLeg, and whether the pose it writes has femur or tibia in the ground: legInside of that pose.
 * poseLeg judges the last bend it tries, the one it keeps, with the ankle where the tarsus put it, and
 * then draws the ankle in to the leg's reach, which leaves it there to the bit unless the leg is
 * stretched past its reach or the sum's last place rounds otherwise (some 4 in 100 on a walk). Where
 * it is left there the pose was judged already, and that is the answer; the leg is judged again only
 * where the ankle moved. A foothold judged through its stance, and a swinging foot held out of the
 * bark, asked legInside a second time of each pose (board task 106f2db8).
 *
 * Args:
 *   body, i, hip, foot, up, stand, pose: as poseLeg takes them.
 *   verdict (PoseVerdict): written.
 *
 * Returns:
 *   number: what poseLeg returns.
 */
export function poseLegJudged(body: Body, i: number, hip: THREE.Vector3, foot: THREE.Vector3, up: THREE.Vector3, stand: THREE.Vector3, pose: LegPose, verdict: PoseVerdict): number {
  const dist = poseLeg(body, i, hip, foot, up, stand, pose), { ankle } = pose, was = _tested.ankle;
  verdict.inside = ankle.x === was.x && ankle.y === was.y && ankle.z === was.z ? _tested.inside : legInside(body, hip, pose.knee, ankle);
  return dist;
}

/** Maximum angle (rad) a drawn knee bend turns about hip-to-ankle in one frame when a smoother clear pose exists. */
export const MAX_KNEE_STEP = 0.22;
const _prev = new THREE.Vector3(), _want = new THREE.Vector3(), _cand = new THREE.Vector3(), _step = new THREE.Vector3();

/**
 * Pose leg i as poseLeg does, then keep the rendered knee's bend direction continuous with its prior
 * frame (`prevBend`) about hip-to-ankle whenever an intermediate or held bend clears the ground.
 * Updates `prevBend` in place to the unit bend direction drawn (board task f85fd63e).
 *
 * Args:
 *   body, i, hip, foot, up, stand, pose: as poseLeg takes them.
 *   prevBend (THREE.Vector3): prior frame's unit bend direction (zero on spawn/reset), updated in place.
 *
 * Returns:
 *   number: what poseLeg returns.
 */
export function poseLegSmooth(
  body: Body, i: number, hip: THREE.Vector3, foot: THREE.Vector3, up: THREE.Vector3, stand: THREE.Vector3,
  prevBend: THREE.Vector3, pose: LegPose,
): number {
  const dist = poseLeg(body, i, hip, foot, up, stand, pose);
  const { knee, ankle } = pose;
  _d.subVectors(ankle, hip).normalize();
  const along = _want.subVectors(knee, hip).dot(_d);
  _want.addScaledVector(_d, -along);
  const off = _want.length();
  _want.divideScalar(off);
  _prev.copy(prevBend).addScaledVector(_d, -prevBend.dot(_d));
  const prevLen = _prev.length();
  if (prevLen < 1e-5) {
    prevBend.copy(_want);
    return dist;
  }
  _prev.divideScalar(prevLen);
  if (_prev.dot(_want) >= Math.cos(MAX_KNEE_STEP)) {
    prevBend.copy(_want);
    return dist;
  }
  const sign = _axis.crossVectors(_prev, _want).dot(_d) < 0 ? -1 : 1;
  const tryBend = (dir: THREE.Vector3): boolean => {
    _cand.copy(hip).addScaledVector(_d, along).addScaledVector(dir, off);
    if (legInside(body, hip, _cand, ankle)) return false;
    knee.copy(_cand);
    prevBend.copy(dir);
    return true;
  };
  for (const angle of [sign * MAX_KNEE_STEP, -sign * MAX_KNEE_STEP, 0, sign * MAX_KNEE_STEP * 1.6]) {
    if (tryBend(_step.copy(_prev).applyQuaternion(_turn.setFromAxisAngle(_d, angle)))) return dist;
  }
  prevBend.copy(_want);
  return dist;
}
