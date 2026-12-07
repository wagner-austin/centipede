/**
 * The house centipede's two pairs of feelers laid on the world: the antennae, longer than the body,
 * and the ultimate legs, trailing far behind it like a second pair of antennae. Each is a chain of
 * thin articles laid end to end from its socket along the directions feeler-motion.ts carries, moved
 * as a rope by feeler-physics.ts. Here their targets are curled clear of the ground and the rocks, and
 * each step is given what a chain meets: the floor its ends rest on and the least turn, up or round,
 * that clears an article's whole tube at its length (turnClear). The step lays its motion clear from
 * the sockets as they stood. A frame's drawing lays that motion again, through the same lay, from the
 * sockets as they now stand, which the body may have carried on since the last step (every other
 * frame at 120 a second has none), into directions of its own, the motion left as the step left it;
 * the butterflies' touch points are read off those same drawn articles, so they are one pose.
 */
import * as THREE from "three";
import type { AntennalSensing } from "./antenna-sensing.js";
import type { Body } from "./body.js";
import { ANTENNA_ARTICLES, BODY, BUG_SCALE, FEELER_ARTICLES_MAX, SEGMENTS, ULTIMATE_ARTICLES, segWidth } from "./dimensions.js";
import type { Chain, FeelerFrame, Feelers } from "./feeler-motion.js";
import { barkClear, restOnBark, turnFromBark } from "./feeler-bark.js";
import { lay, moveChain, type Clear, type Floor, type FloorNear, type Rest } from "./feeler-physics.js";
import { rockClears, rockTopAt, type Obstacle } from "./rocks.js";
import type { StoneField } from "./stones.js";
import { TERRAIN_SLOPE, terrainHeight } from "./terrain.js";
import { clamp } from "./overlay/CursorState.js";
import { held, setBone } from "./util.js";

const ANT_BASE = 0.13 * BUG_SCALE, ANT_TAPER = 0.985, ANT_THICK = 0.0135 * BUG_SCALE;
const ULT_BASE = 0.155 * BUG_SCALE, ULT_TAPER = 0.99, ULT_THICK = 0.012 * BUG_SCALE;
const NEAR = 6 * BUG_SCALE;                     // rocks further than this from the head or tail are ignored
/** The last segment: where the ultimate legs are socketed, and what the rocks they may meet are near. */
const TAIL = SEGMENTS - 1;
const POINT_EVERY = 4;              // every 4th article's end is kept as a touch point
export const ANTENNA_POINTS = 2 * ANTENNA_ARTICLES / POINT_EVERY;
/** How far past its own radius a drawn article stays off the ground and the rocks. */
export const CLEAR_MARGIN = 0.004 * BUG_SCALE;
const LIFT_HALVINGS = 16;           // how finely the least turn that clears is found

/** Antenna article k's length and radius. */
export const antennaLength = (k: number): number => ANT_BASE * Math.pow(ANT_TAPER, k);
export const antennaRadius = (k: number): number => ANT_THICK * Math.pow(0.962, k);
/** Ultimate-leg article k's length and radius. */
export const ultimateLength = (k: number): number => ULT_BASE * Math.pow(ULT_TAPER, k);
export const ultimateRadius = (k: number): number => ULT_THICK * Math.pow(0.95, k);

/** The highest the ground or a rock stands at (x, z). */
function floorAt(ground: StoneField, rocks: readonly Obstacle[], x: number, z: number): number {
  // sampled thousands of times a step, so no array is made for the rocks
  let h = ground.surface(x, z);
  for (const r of rocks) h = Math.max(h, rockTopAt(r, x, z));
  return h;
}

/**
 * At least as high as floorAt stands anywhere within r of (x, z): the soil there, risen by its
 * steepest slope over r; the peak of every stone whose top reaches within r on both axes (peakNear);
 * and the highest ring of every rock whose footprint comes within r, its envelope highest at the
 * middle. ROUNDING more is added for the sums the soil is worked in.
 *
 * Args:
 *   ground (StoneField): soil and stones.
 *   rocks (readonly Obstacle[]): the rocks.
 *   x (number): the centre's x.
 *   z (number): its z.
 *   r (number): how far about it.
 *
 * Returns:
 *   number: that height.
 */
export function floorNear(ground: StoneField, rocks: readonly Obstacle[], x: number, z: number, r: number): number {
  let h = Math.max(terrainHeight(x, z) + TERRAIN_SLOPE * r + ROUNDING, ground.peakNear(x, z, r));
  for (const rock of rocks) if (Math.hypot(rock.x - x, rock.z - z) < rock.r + r) h = Math.max(h, rock.y + held(rock.env[0], 0, rock.env.length));
  return h;
}

/** Far more than the rounding of a few sums of heights a few units high, and far less than any gap. */
const ROUNDING = 1e-9;

/**
 * Whether the article from p along d for len stands gap above or beside every rock along its whole
 * length (rockClears's conservative cylindrical enlargement, its base included) and above the
 * ground continuously through its sole field certificate. Stone grids include horizontal tube
 * width and raised cell sides; analytic soil uses a curvature bound. A base not clear clears nothing.
 */
function clearAlong(ground: StoneField, rocks: readonly Obstacle[], p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  for (const r of rocks) if (!rockClears(r, p, d, len, gap, gap)) return false;
  return ground.clears(p, d, len, gap);
}

/** A way of turning an article by an angle a, writing its new direction. */
interface Turn { (a: number, out: THREE.Vector3): THREE.Vector3 }

/**
 * Turn direction d by an angle that keeps the article from p of length len gap clear of the floor:
 * up, about the horizontal axis across it (over a stone or a rock's top, and straight up at most,
 * which clears whatever its base clears), or, where only a rock or a stem is in the way and not the
 * ground, sideways about the vertical, either way (round the stem or the rock's side, up to a
 * quarter turn, where that clears). Each is found by LIFT_HALVINGS halvings between none, which
 * does not clear, and its most, which does: the angle taken clears and the angle one halving's
 * width below it does not. Clearance need not grow with the angle, so that is the turn the halving
 * meets, not always the least. The smallest of the turns found is taken. Its length is kept.
 *
 * Args:
 *   ground (StoneField): soil and stones.
 *   rocks (readonly Obstacle[]): the rocks near it.
 *   p (THREE.Vector3): the article's base: a socket, or the end of an article laid clear.
 *   d (THREE.Vector3): its unit direction, turned in place.
 *   len (number): its length.
 *   gap (number): how far clear it stays.
 *
 * Returns:
 *   boolean: whether it had to turn.
 *
 * Raises:
 *   RangeError: FEELER_BASE_NOT_CLEAR where no turn clears it, which only a base itself not gap
 *     clear of the floor leaves; laid clear, an article's end is, so only a socket in the floor.
 */
export function turnClear(ground: StoneField, rocks: readonly Obstacle[], p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  if (clearAlong(ground, rocks, p, d, len, gap)) return false;
  const heading = Math.atan2(d.x, d.z), elev = Math.atan2(d.y, Math.hypot(d.x, d.z));
  const toward = (h: number, e: number, out: THREE.Vector3): THREE.Vector3 =>
    out.set(Math.sin(h) * Math.cos(e), Math.sin(e), Math.cos(h) * Math.cos(e));
  const turns: readonly (readonly [Turn, number])[] = [
    [(a, out): THREE.Vector3 => toward(heading, elev + a, out), Math.PI / 2 - elev],
    [(a, out): THREE.Vector3 => toward(heading + a, elev, out), Math.PI / 2],
    [(a, out): THREE.Vector3 => toward(heading - a, elev, out), Math.PI / 2],
  ];
  // only a rock or a stem, not the ground, is gone round: on the ground the turn is up alone
  const round = clearAlong(ground, [], p, d, len, gap) ? turns : turns.slice(0, 1);
  let best = Infinity;
  // each turn is halved only between none, which does not clear, and its most, where that clears
  for (const [turn, most] of round) {
    if (!clearAlong(ground, rocks, p, turn(most, _t), len, gap)) continue;
    let lo = 0, hi = most;
    for (let k = 0; k < LIFT_HALVINGS; k++) {
      const mid = (lo + hi) / 2;
      if (clearAlong(ground, rocks, p, turn(mid, _t), len, gap)) hi = mid; else lo = mid;
    }
    if (hi < best) { best = hi; turn(hi, _best); }
  }
  // straight up clears whatever its base clears (the soil and every rock's top are heights over the
  // ground's plan), so only a base itself not clear leaves no turn: one the feeler cannot be laid from
  if (best === Infinity) throw new RangeError(`FEELER_BASE_NOT_CLEAR: an article's base at (${p.x}, ${p.y}, ${p.z}) stands less than ${gap} clear of the floor`);
  d.copy(_best);
  return true;
}

const _t = new THREE.Vector3(), _best = new THREE.Vector3();

/** The rocks within NEAR of (x, z); one that far off along x alone is no nearer, and is passed without its distance. */
const nearRocks = (rocks: readonly Obstacle[], x: number, z: number): Obstacle[] =>
  rocks.filter(r => Math.abs(r.x - x) - r.r < NEAR && Math.hypot(r.x - x, r.z - z) - r.r < NEAR);

/** What is shown each chain at its socket: the chain, its side's index (0 left) and the socket, which it may move. */
interface AtSocket { (chain: Chain, sIdx: number, socket: THREE.Vector3): void }

/** Show each antenna its socket in the head. */
export function antennaSockets(headMat: THREE.Matrix4, feelers: Feelers, each: AtSocket): void {
  feelers.antennae.forEach((chain, sIdx) => { each(chain, sIdx, _p.set((2 * sIdx - 1) * 0.07 * BUG_SCALE, 0.06 * BUG_SCALE, 0.2 * BUG_SCALE).applyMatrix4(headMat)); });
}

/** Show each ultimate leg its socket on the last segment. */
function ultimateSockets(body: Body, feelers: Feelers, each: AtSocket): void {
  const M = body.segMat(TAIL);
  feelers.ultimate.forEach((chain, sIdx) => { each(chain, sIdx, _p.set((2 * sIdx - 1) * segWidth(TAIL) * 0.55, BODY.hipY, -0.06 * BUG_SCALE).applyMatrix4(M)); });
}

/** How far above where an article would touch its target is held. */
export const HOVER = 0.02 * BUG_SCALE;

/**
 * Article k of a chain's n targets with its elevation raised by its share of `curl` (none at the
 * root, all of it at the tip, and never past straight up), from the heading and elevation (aims) its
 * target had, written to out. No curl leaves the target exactly as it was aimed.
 */
function curled(chain: Chain, k: number, n: number, curl: number, out: THREE.Vector3): THREE.Vector3 {
  if (curl === 0) return out.copy(held(chain.targets[k], k, chain.targets.length));
  const elev = Math.min(Math.PI / 2, held(_elev[k], k, _elev.length) + curl * (k + 1) / n), across = Math.cos(elev);
  return out.set(held(_sinHeading[k], k, _sinHeading.length) * across, Math.sin(elev), held(_cosHeading[k], k, _cosHeading.length) * across);
}

/** Read each of a chain's targets' heading, as its sine and cosine, and elevation, which every curl of them raises from. */
function aims(chain: Chain): void {
  chain.targets.forEach((dir, k) => {
    const heading = Math.atan2(dir.x, dir.z);
    _sinHeading[k] = Math.sin(heading);
    _cosHeading[k] = Math.cos(heading);
    _elev[k] = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
  });
}

/**
 * Read each of a chain's n articles' length into _lens and the gap its target keeps over the floor
 * into _hovers, once a step for every try of its targets' curl.
 */
function readChain(n: number, length: (k: number) => number, radius: (k: number) => number): void {
  for (let k = 0; k < n; k++) {
    _lens[k] = length(k);
    _hovers[k] = radius(k) + CLEAR_MARGIN + HOVER;
  }
}

/**
 * Whether a chain's n targets, laid end to end from p, each curled by `curl` (curled), keep the gaps
 * readChain supplied: article radius plus CLEAR_MARGIN and HOVER. Judged from the root
 * out against the floor and bark, so the first article that fails ends it.
 */
function curledClear(chain: Chain, body: Body, rocks: readonly Obstacle[], p: THREE.Vector3, n: number, curl: number): boolean {
  _q.copy(p);
  for (let k = 0; k < n; k++) {
    curled(chain, k, n, curl, _c);
    const len = held(_lens[k], k, _lens.length);
    if (!clearAlong(body.ground.stones, rocks, _q, _c, len, held(_hovers[k], k, _hovers.length)) || !barkClear(body.ground.trees, _q, _c, len, held(_hovers[k], k, _hovers.length))) return false;
    _q.addScaledVector(_c, len);
  }
  return true;
}

/**
 * A step of curl, a whole number from `least` to `steps`, where clearAt turns true as the curl
 * grows: one clearAt answered true for, with either no step below it (`least`) or clearAt answering
 * false for the step just below. From `from`, if it clears, it goes down, otherwise up: out by steps
 * doubling each time until a step on the other side is met, then halved between the two. Clearance
 * need not grow with the curl (raising a chain draws its tip back, which may bring it down over a
 * rock it passed above), so the step answered is the turn this search meets: not always the least
 * that clears, nor always the one nearest `from`. Null is a miss: clearAt answered false for every
 * step asked, `steps` among them, which does not show that no step clears, as one between two it
 * asked may.
 *
 * Args:
 *   from (number): the step to start from, `least` to `steps`.
 *   least (number): the least step asked about.
 *   steps (number): the most curl, a half turn at the tip.
 *   clearAt (function): whether a step of curl holds the chain clear.
 *
 * Returns:
 *   number | null: that step, or null on a miss.
 */
export function clearCurlFrom(from: number, least: number, steps: number, clearAt: (m: number) => boolean): number | null {
  // lo was answered false, or is least - 1, below every step asked about; hi was answered true; NaN is a side not yet found
  let lo = NaN, hi = NaN;
  if (clearAt(from)) {
    hi = from;
    for (let s = 1; Number.isNaN(lo); s *= 2) {
      const below = hi - s;
      if (below < least) lo = least - 1;
      else if (clearAt(below)) hi = below;
      else lo = below;
    }
  } else {
    lo = from;
    for (let s = 1; Number.isNaN(hi); s *= 2) {
      const above = Math.min(lo + s, steps);
      // every step up to the most was asked, and none cleared
      if (above === lo) return null;
      if (clearAt(above)) hi = above; else lo = above;
    }
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (clearAt(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

/**
 * Hold a chain's ordinary targets, laid end to end from p, at their physical clearance plus HOVER.
 * Clear as aimed, they are left alone. Otherwise
 * they are curled up from the root, more toward the tip as an antenna is raised
 * off what it meets; so the target curve stays smooth, with no bend at the article that met the
 * floor, and the feeler, drawn toward it under its own weight, comes down to rest on what is under
 * it. The curl is a whole number of CURLS' steps of a half turn at the tip, clearCurlFrom's from 1
 * up, sought from where the last step left it (chain.lift), so it moves little from step to step and
 * is found in as many tries as it moved (board task efb1203f: the frame cost a walk pays). Every curl
 * taken was tried and cleared. Where none tried clears (a miss), as before a rock too tall to curl
 * over, the targets stay as aimed and chain.lift is null: a goal the feeler reaches for, not a pose
 * known clear, and what holds the feeler itself clear is the rope's contact, which lays every drawn
 * and stepped article clear (moveChain, lay, walk).
 */
function clearChainTargets(chain: Chain, body: Body, rocks: readonly Obstacle[], p: THREE.Vector3,
  length: (k: number) => number, radius: (k: number) => number, smooth: boolean): void {
  const n = chain.targets.length;
  readChain(n, length, radius);
  let m: number | null;
  if (curledClear(chain, body, rocks, p, n, 0)) {
    m = 0;
  } else {
    aims(chain);
    const from = Math.max(1, chain.lift ?? CURLS);
    m = clearCurlFrom(from, 1, CURLS, s => curledClear(chain, body, rocks, p, n, (s / CURLS) * Math.PI));
  }
  chain.lift = m;
  const want = m ?? 0;
  chain.appliedLift = smooth ? chain.appliedLift + clamp(want - chain.appliedLift, -LIFT_STEP_MAX, LIFT_STEP_MAX) : want;
  if (chain.appliedLift > 0) {
    if (m === 0) aims(chain);
    chain.targets.forEach((dir, k) => { curled(chain, k, n, (chain.appliedLift / CURLS) * Math.PI, dir); });
  }
}

const _q = new THREE.Vector3(), _c = new THREE.Vector3(), _lens: number[] = [], _hovers: number[] = [];
const _sinHeading: number[] = [], _cosHeading: number[] = [], _elev: number[] = [];

/** How finely the curl that clears a chain's targets is found: a half turn at the tip in this many steps. */
const CURLS = 4096;
/** Maximum curl steps applied per FEELER_STEP (~2.2 rad/s at the tip) so passing rocks never snaps the feeler. */
const LIFT_STEP_MAX = 48;

/** The rocks near each end of the body: those the antennae meet, and those the ultimate legs do. */
interface RocksAbout { readonly ahead: readonly Obstacle[]; readonly behind: readonly Obstacle[] }

/** The rocks within NEAR of the head, as headMat places it, and of the last segment. */
function rocksAbout(body: Body, headMat: THREE.Matrix4): RocksAbout {
  _h.setFromMatrixPosition(headMat);
  const tail = body.seg(TAIL);
  return { ahead: nearRocks(body.rocks, _h.x, _h.z), behind: nearRocks(body.rocks, tail.x, tail.z) };
}

/** Turn both pairs of feelers' targets clear, each against the rocks near its own end of the body. */
function clearTargets(body: Body, headMat: THREE.Matrix4, feelers: Feelers, near: RocksAbout, smooth: boolean): void {
  antennaSockets(headMat, feelers, (chain, _, p) => {
    clearChainTargets(chain, body, near.ahead, p, antennaLength, antennaRadius, smooth);
  });
  ultimateSockets(body, feelers, (chain, _, p) => { clearChainTargets(chain, body, near.behind, p, ultimateLength, ultimateRadius, smooth); });
}

/**
 * What a chain meets: the rocks, how far clear of them each article's end stays, the floor, a bound
 * on it about a point, and how a tube is turned clear.
 */
interface Contact {
  readonly rocks: readonly Obstacle[];
  readonly gap: (k: number) => number;
  readonly floor: Floor;
  readonly near: FloorNear;
  readonly clear: Clear;
  readonly bark: Rest;
}

/** What a chain of articles length(k) long and radius(k) thick meets among the ground and these rocks. */
function contact(body: Body, rocks: readonly Obstacle[], length: (k: number) => number, radius: (k: number) => number): Contact {
  return {
    rocks,
    gap: k => radius(k) + CLEAR_MARGIN,
    floor: (x, z) => floorAt(body.ground.stones, rocks, x, z),
    near: (x, z, r) => floorNear(body.ground.stones, rocks, x, z, r),
    bark: (p, gap) => restOnBark(body.ground.trees, p, gap),
    clear: (base, dir, k): boolean => {
      const len = length(k), gap = radius(k) + CLEAR_MARGIN;
      const turned = turnClear(body.ground.stones, rocks, base, dir, len, gap);
      if (barkClear(body.ground.trees, base, dir, len, gap)) return turned;
      turnFromBark(body.ground.trees, base, dir, len, gap, d =>
        clearAlong(body.ground.stones, rocks, base, d, len, gap) && barkClear(body.ground.trees, base, d, len, gap));
      return true;
    },
  };
}

/**
 * Lay a chain's motion from its socket p as the socket now stands, and walk it, showing each article
 * its base and its end. The motion was cleared where its last step left the socket, which the body
 * may since have carried on: a frame at 120 a second draws every other one with no step of the
 * feelers in it. So what is drawn is laid as a step's last pass lays it (lay), into directions of
 * its own: every end put where the ground and the rocks leave room, every tube turned clear and every
 * article its length, the motion itself left as it is. A socket standing exactly where the step left
 * it, as every frame at 60 a second has it, draws the motion as that step laid it, clear already.
 */
function walk(chain: Chain, p: THREE.Vector3, length: (k: number) => number, meets: Contact,
  each: (k: number, base: THREE.Vector3, end: THREE.Vector3) => void): void {
  const dirs = p.equals(chain.socket) ? chain.dirs : relaid(chain, p, length, meets);
  dirs.forEach((dir, k) => {
    _n.copy(p).addScaledVector(dir, length(k));
    each(k, p, _n);
    p.copy(_n);
  });
}

/** A chain's motion laid from p as a step's last pass lays it, into walk's own directions. */
function relaid(chain: Chain, p: THREE.Vector3, length: (k: number) => number, meets: Contact): readonly THREE.Vector3[] {
  const dirs = _drawn.slice(0, chain.dirs.length);
  _s.copy(p);
  chain.dirs.forEach((dir, k) => { held(_ends[k], k, _ends.length).copy(_s.addScaledVector(dir, length(k))); });
  // what is drawn was moved by no step here, so no bound on the floor about it is known
  lay(_ends, p, dirs, length, meets.gap, meets.floor, () => false, meets.rocks, meets.clear, _met, meets.bark);
  return dirs;
}

/** Scratch for walk: the drawn directions and ends of the longest chain, and whether each met anything. */
const _drawn = Array.from({ length: FEELER_ARTICLES_MAX }, () => new THREE.Vector3());
const _ends = Array.from({ length: FEELER_ARTICLES_MAX }, () => new THREE.Vector3());
const _met = Array.from({ length: FEELER_ARTICLES_MAX }, () => false), _s = new THREE.Vector3();

/**
 * Live dt of the game clock in the feelers: aim them from the head and tail as they now are, hold
 * their targets off what is under them, spring toward the targets, and lay what moved clear.
 *
 * Args:
 *   feelers (Feelers): their motion.
 *   dt (number): seconds of the game clock.
 *   f (FeelerFrame): the head and tail at the end of the step.
 *   body (Body): the trunk, its last segment's matrix where the ultimate legs are socketed.
 *   headMat (THREE.Matrix4): the head's matrix, f's head as a matrix.
 */
export function stepFeelers(feelers: Feelers, dt: number, f: FeelerFrame, body: Body, headMat: THREE.Matrix4, sense: AntennalSensing): void {
  feelers.aim(dt, f);
  const near = rocksAbout(body, headMat);
  clearTargets(body, headMat, feelers, near, true);
  // First lift the ordinary curve off its substrate, then let the distal articles reach for touch.
  // Curling a contact goal clear would withdraw it over the obstacle. These are spring targets;
  // moveChain and lay still enforce every physical article's length and tube clearance below.
  sense.prepare(dt, f, body, feelers, headMat);
  const move = (chain: Chain, p: THREE.Vector3, frame: THREE.Quaternion, length: (k: number) => number, meets: Contact): void => {
    moveChain(chain, p, frame, dt, length, meets.gap, meets.floor, meets.near, meets.rocks, meets.clear, meets.bark);
  };
  const ahead = contact(body, near.ahead, antennaLength, antennaRadius), behind = contact(body, near.behind, ultimateLength, ultimateRadius);
  antennaSockets(headMat, feelers, (chain, _, p) => { move(chain, p, f.headQuat, antennaLength, ahead); });
  ultimateSockets(body, feelers, (chain, _, p) => { move(chain, p, f.tailQuat, ultimateLength, behind); });
  sense.observe(f, body, feelers);
}

/**
 * Stand the feelers at rest on their targets, held off what is under them, as a fresh animal's are.
 * Targets curled clear stand HOVER higher than the motion needs, so the motion standing on them is
 * clear already. Targets the curl missed are not known clear, so the motion standing on them is
 * not either: it is drawn laid clear (walk, as a chain no step has yet moved), and the first step
 * lays the motion itself.
 *
 * Args:
 *   feelers (Feelers): their motion.
 *   f (FeelerFrame): the head and tail as they are.
 *   body (Body): the trunk.
 *   headMat (THREE.Matrix4): the head's matrix.
 */
export function settleFeelers(feelers: Feelers, f: FeelerFrame, body: Body, headMat: THREE.Matrix4): void {
  feelers.aim(0, f);
  clearTargets(body, headMat, feelers, rocksAbout(body, headMat), false);
  feelers.settle();
  for (const c of feelers.antennae) c.frame.copy(f.headQuat);
  for (const c of feelers.ultimate) c.frame.copy(f.tailQuat);
}

/** Where both antennae's touch points and tips are written. */
export interface AntennaOut {
  /** Points spaced out along both antennae, what touches a butterfly. */
  readonly points: readonly THREE.Vector3[];
  /** The two tips. */
  readonly tips: readonly THREE.Vector3[];
}

/**
 * Draw both antennae as their motion stands, laid clear from their sockets as the head now holds them
 * (walk), and write their touch points and tips from the same articles.
 *
 * Args:
 *   mesh (THREE.InstancedMesh): their articles, left then right.
 *   headMat (THREE.Matrix4): the head's matrix, which they are socketed in.
 *   body (Body): the trunk, whose ground and rocks they are laid clear of.
 *   feelers (Feelers): their motion.
 *   out (AntennaOut): written.
 */
export function writeAntennae(mesh: THREE.InstancedMesh, headMat: THREE.Matrix4, body: Body, feelers: Feelers, out: AntennaOut): void {
  const meets = contact(body, rocksAbout(body, headMat).ahead, antennaLength, antennaRadius);
  antennaSockets(headMat, feelers, (chain, sIdx, p) => {
    walk(chain, p, antennaLength, meets, (k, base, end) => {
      setBone(mesh, sIdx * ANTENNA_ARTICLES + k, base, end, antennaRadius(k));
      if (k % POINT_EVERY === POINT_EVERY - 1) held(out.points[(sIdx * ANTENNA_ARTICLES + k - POINT_EVERY + 1) / POINT_EVERY], (sIdx * ANTENNA_ARTICLES + k - POINT_EVERY + 1) / POINT_EVERY, out.points.length).copy(end);
      if (k === ANTENNA_ARTICLES - 1) held(out.tips[sIdx], sIdx, out.tips.length).copy(end);
    });
  });
  mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Draw both ultimate legs as their motion stands, laid clear from their sockets as the last segment
 * now holds them (walk).
 *
 * Args:
 *   mesh (THREE.InstancedMesh): their articles, left then right.
 *   body (Body): the trunk, whose last segment they are socketed on and whose ground and rocks they
 *     are laid clear of.
 *   feelers (Feelers): their motion.
 */
export function writeUltimate(mesh: THREE.InstancedMesh, body: Body, feelers: Feelers): void {
  const tail = body.seg(TAIL), meets = contact(body, nearRocks(body.rocks, tail.x, tail.z), ultimateLength, ultimateRadius);
  ultimateSockets(body, feelers, (chain, sIdx, p) => {
    walk(chain, p, ultimateLength, meets, (k, base, end) => { setBone(mesh, sIdx * ULTIMATE_ARTICLES + k, base, end, ultimateRadius(k)); });
  });
  mesh.instanceMatrix.needsUpdate = true;
}

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _h = new THREE.Vector3();
