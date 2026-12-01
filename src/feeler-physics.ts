/**
 * A feeler moved as a hierarchical springy bone chain: each article keeps its unit direction and
 * angular velocity in the world, hangs under gravity and slows in the air. The first article is
 * held in its socket, turned clear of the ground, rocks and bark. Each article after it springs
 * toward its target bend relative to its actual parent article — solved in a single root-to-tip
 * implicit backward-Euler pass — so a turn, sway or obstacle deflection propagates monotonically
 * from base to tip as a genuine elastic wave, with exact bone lengths preserved automatically.
 * Ground, rock and bark contact project each article's end and whole tube clear within the same
 * pass, recovering the post-contact angular and linear velocities and applying surface friction.
 */
import * as THREE from "three";
import { FEELER_ARTICLES_MAX } from "./dimensions.js";
import type { Chain } from "./feeler-motion.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import { held } from "./util.js";

/** Additional solid contact, in three dimensions; returns whether the point moved. */
export interface Rest { (p: THREE.Vector3, gap: number): boolean }

/** The highest the ground or a rock stands at (x, z). */
export interface Floor { (x: number, z: number): number }

/** At least as high as the Floor stands anywhere within r of (x, z): a bound on it there. */
export interface FloorNear { (x: number, z: number, r: number): number }

/**
 * How far an article's end may go from where it stood and still be judged clear by the bound on the
 * floor taken there (FloorNear, heldClear).
 */
export const REACH = 1 / 16;

/**
 * Whether point b lies within REACH of (ax, az) on the ground's plan and no lower than `above`, an
 * end's gap over the most the floor stands within REACH of there: so neither the ground nor any rock
 * can move it (rest), and the step need not ask them.
 *
 * Args:
 *   ax (number): the x where the bound was taken.
 *   az (number): its z.
 *   above (number): the bound there plus the end's gap.
 *   b (THREE.Vector3): the end.
 *
 * Returns:
 *   boolean: whether it is held clear.
 */
export function heldClear(ax: number, az: number, above: number, b: THREE.Vector3): boolean {
  const ox = b.x - ax, oz = b.z - az;
  return ox * ox + oz * oz <= REACH * REACH && b.y >= above;
}

/** A point further than this below a rock's top, inside its side, is pushed out round it, not lifted. */
export const LIFT_MAX = 0.04;

/** A length or radius of article k. */
interface PerArticle { (k: number): number }

/**
 * Turn article k, from base along dir, clear of the ground and the rocks along its whole tube, its
 * length kept; whether it had to turn. A base no turn clears it from is refused (turnClear), and the
 * refusal goes on out of the step or the drawing that asked.
 */
export interface Clear { (base: THREE.Vector3, dir: THREE.Vector3, k: number): boolean }

/**
 * How far from a rock's centre its side stands at height h: the inner edge of the first ring of its
 * envelope, from the middle out, whose top lies no more than LIFT_MAX above h, or its footprint's
 * edge where none does.
 *
 * Args:
 *   rock (Obstacle): the rock.
 *   h (number): the height, the point's own less its gap.
 *
 * Returns:
 *   number: that distance.
 */
function sideAt(rock: Obstacle, h: number): number {
  const bins = rock.env.length;
  for (let b = 0; b < bins; b++) if (rock.y + held(rock.env[b], b, rock.env.length) - h <= LIFT_MAX) return (b / bins) * rock.r;
  return rock.r;
}

/**
 * Put point y, an article's end gap clear of them, out of the side of every rock it is in: deeper
 * than LIFT_MAX below the rock's top where it stands, and so nearer the centre than the rock's side
 * at its height (sideAt).
 *
 * Args:
 *   y (THREE.Vector3): the point, moved in place.
 *   gap (number): how far clear it stays.
 *   rocks (readonly Obstacle[]): the rocks near it.
 *
 * Returns:
 *   boolean: whether it had to move, so it is in touch.
 */
function outOfSides(y: THREE.Vector3, gap: number, rocks: readonly Obstacle[]): boolean {
  let moved = false;
  for (const r of rocks) {
    if (rockTopAt(r, y.x, y.z) + gap - y.y <= LIFT_MAX) continue;
    const out = sideAt(r, y.y - gap) + gap, dx = y.x - r.x, dz = y.z - r.z, d = Math.hypot(dx, dz);
    y.x = d === 0 ? r.x + out : r.x + dx * (out / d);
    y.z = d === 0 ? r.z : r.z + dz * (out / d);
    moved = true;
  }
  return moved;
}

/**
 * Put point y, an article's end gap above it all, where the ground and the rocks leave room: out of
 * any rock's side it is deep in (outOfSides), then up onto the floor where it is below it.
 *
 * Args:
 *   y (THREE.Vector3): the point, moved in place.
 *   gap (number): how far clear it stays.
 *   floor (Floor): the ground and the rocks' height.
 *   rocks (readonly Obstacle[]): the rocks near it.
 *
 * Returns:
 *   boolean: whether it had to move, so it is in touch.
 */
export function rest(y: THREE.Vector3, gap: number, floor: Floor, rocks: readonly Obstacle[]): boolean {
  const pushed = outOfSides(y, gap, rocks), under = floor(y.x, y.z) + gap;
  if (y.y >= under) return pushed;
  y.y = under;
  return true;
}

/**
 * Pick a unit axis orthogonal to unit vector `a`, for antiparallel rotation recovery.
 *
 * Args:
 *   out (THREE.Vector3): written with the unit axis.
 *   a (THREE.Vector3): the reference unit direction.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
function orthogonalAxis(out: THREE.Vector3, a: THREE.Vector3): THREE.Vector3 {
  if (Math.abs(a.x) < 0.9) _aux.set(1, 0, 0);
  else _aux.set(0, 1, 0);
  return out.crossVectors(a, _aux).normalize();
}

/**
 * Shortest-arc rotation vector (axis * angle) from unit `a` to unit `b`.
 *
 * Args:
 *   out (THREE.Vector3): written with the rotation vector.
 *   a (THREE.Vector3): starting unit direction.
 *   b (THREE.Vector3): ending unit direction.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
function rotVec(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  const dot = Math.max(-1, Math.min(1, a.dot(b)));
  out.crossVectors(a, b);
  const sin = out.length();
  if (sin === 0) return dot >= 0 ? out.set(0, 0, 0) : orthogonalAxis(out, a).multiplyScalar(Math.PI);
  return out.multiplyScalar(Math.atan2(sin, dot) / sin);
}

/**
 * Restoring spring vector from unit `a` toward unit `b`: `a x b` (magnitude `sin theta`) for
 * `theta <= pi/2` so equilibrium under gravity satisfies `tan theta = g / (omega^2 * len)`
 * exactly, and `(2 - sin theta) * axis` for `theta > pi/2` — C^1 continuous at `theta = pi/2`
 * (value 1, derivative 0 from both sides) and strictly increasing to 2 at `pi` with zero stall.
 *
 * Args:
 *   out (THREE.Vector3): written with the restoring vector.
 *   a (THREE.Vector3): current unit direction.
 *   b (THREE.Vector3): desired unit direction.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
function springErr(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  const dot = Math.max(-1, Math.min(1, a.dot(b)));
  out.crossVectors(a, b);
  const sin = out.length();
  if (sin === 0) return dot >= 0 ? out.set(0, 0, 0) : orthogonalAxis(out, a).multiplyScalar(2);
  if (dot >= 0) return out;
  return out.multiplyScalar((2 - sin) / sin);
}

/**
 * Rotate unit vector `v` in place by rotation vector `r` (axis * angle).
 *
 * Args:
 *   v (THREE.Vector3): unit direction, rotated in place.
 *   r (THREE.Vector3): rotation vector (rad).
 */
function applyRotVec(v: THREE.Vector3, r: THREE.Vector3): void {
  const angle = r.length();
  if (angle < 1e-12) return;
  _axis.copy(r).divideScalar(angle);
  _qStep.setFromAxisAngle(_axis, angle);
  v.applyQuaternion(_qStep).normalize();
}

/**
 * Transport child target `b` by the shortest-arc parent displacement from parent target `a` to
 * actual parent `v`, preserving the relative bend angle `a · b === v · out` for every pair with a
 * defined cross-product axis (`|a x v| > 0`). Only at an exact numerical antipode (`|a x v| === 0`
 * and `a · v < 0`, where no unique shortest-arc plane exists) does it rotate `b` by pi about a
 * deterministic orthogonal axis `orthogonalAxis(a)`, still preserving `v · out === a · b`.
 *
 * Args:
 *   out (THREE.Vector3): written with the transported unit direction.
 *   a (THREE.Vector3): parent target unit direction.
 *   b (THREE.Vector3): child target unit direction.
 *   v (THREE.Vector3): actual parent unit direction.
 *
 * Returns:
 *   THREE.Vector3: out.
 */
function transportDir(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, v: THREE.Vector3): THREE.Vector3 {
  const dot = Math.max(-1, Math.min(1, a.dot(v)));
  _axis.crossVectors(a, v);
  const sin = _axis.length();
  if (sin === 0) {
    if (dot >= 0) return out.copy(b);
    orthogonalAxis(_axis, a);
    return out.copy(_axis).multiplyScalar(2 * b.dot(_axis)).sub(b).normalize();
  }
  _axis.divideScalar(sin);
  _qRel.setFromAxisAngle(_axis, Math.atan2(sin, dot));
  return out.copy(b).applyQuaternion(_qRel).normalize();
}

/**
 * Move a bone chain dt on from where it was, its socket now at `socket`.
 *
 * Args:
 *   chain (Chain): its articles, velocities, angular velocities and targets; moved in place.
 *   socket (THREE.Vector3): where its first article starts now.
 *   frame (THREE.Quaternion): how the frame it is socketed in is turned in the world now.
 *   dt (number): seconds of the game clock, more than 0.
 *   length (PerArticle): article k's length.
 *   gap (PerArticle): how far clear of what is under it article k's end stays.
 *   floor (Floor): the ground and the rocks' height.
 *   near (FloorNear): a bound on floor about a point.
 *   rocks (readonly Obstacle[]): the rocks near it.
 *   clear (Clear): turns an article's whole tube clear of them.
 *   bark (Rest): projects ends out of three-dimensional wood.
 *
 * Raises:
 *   RangeError: INDEX_OUT_OF_RANGE for a chain of more than FEELER_ARTICLES_MAX articles, which the
 *     step's scratch does not hold; FEELER_ARTICLE_COLLAPSED where an article has zero length or
 *     its end collapses onto its base.
 */
export function moveChain(chain: Chain, socket: THREE.Vector3, frame: THREE.Quaternion, dt: number, length: PerArticle, gap: PerArticle,
  floor: Floor, near: FloorNear, rocks: readonly Obstacle[], clear: Clear, bark: Rest): void {
  const t = chain.tuning, n = chain.dirs.length;
  const air = Math.exp(-t.air * dt), keep = Math.exp(-t.friction * dt);
  // Carry the chain round by its share of how its socket frame turned since the last step.
  _turn.copy(chain.frame).invert().premultiply(frame);
  _carried.identity().slerp(_turn, t.carry);
  for (let k = 0; k < n; k++) {
    held(chain.dirs[k], k, n).applyQuaternion(_carried).normalize();
    held(chain.vels[k], k, n).applyQuaternion(_carried);
    held(chain.angVels[k], k, n).applyQuaternion(_carried);
  }
  chain.frame.copy(frame);

  // Lay each previous end from the current socket and bound the floor around it once.
  _p.copy(socket);
  for (let k = 0; k < n; k++) {
    const len = length(k);
    if (len <= 0) throw new RangeError(`FEELER_ARTICLE_COLLAPSED: article ${k}'s end lies on its base`);
    const j = held(_joints[k], k, _joints.length);
    const was = held(_was[k], k, _was.length).copy(_p.addScaledVector(held(chain.dirs[k], k, n), len));
    j.len = len;
    j.gap = gap(k);
    j.ax = was.x;
    j.az = was.z;
    j.above = near(was.x, was.z, REACH) + j.gap;
  }

  // First article: held in its socket on its target, turned clear of solid obstacles.
  const dir0 = held(chain.dirs[0], 0, n);
  const j0 = held(_joints[0], 0, _joints.length);
  _prevDir.copy(dir0);
  dir0.copy(held(chain.targets[0], 0, n));
  const turned0 = clear(socket, dir0, 0);
  chain.touching[0] = turned0;
  const y0 = held(_y[0], 0, _y.length).copy(socket).addScaledVector(dir0, j0.len);
  rotVec(held(chain.angVels[0], 0, n), _prevDir, dir0).divideScalar(dt);

  // Remaining articles: single root-to-tip implicit rotational spring pass with solid contact.
  _base.copy(y0);
  for (let k = 1; k < n; k++) {
    const j = held(_joints[k], k, _joints.length);
    const dir = held(chain.dirs[k], k, n);
    const parentDir = held(chain.dirs[k - 1], k - 1, n);
    const prevTarget = held(chain.targets[k - 1], k - 1, n);
    const target = held(chain.targets[k], k, n);
    const w = held(chain.angVels[k], k, n);
    const omega = held(chain.omegas[k], k, n);
    const ks = omega * omega, cj = 2 * t.damping * omega;

    _prevDir.copy(dir);
    transportDir(_desired, prevTarget, target, parentDir);
    springErr(_err, dir, _desired);
    _grav.crossVectors(dir, DOWN).multiplyScalar(t.gravity / j.len);

    const denom = 1 + dt * cj + dt * dt * ks;
    w.multiplyScalar(air).addScaledVector(_err, dt * ks).addScaledVector(_grav, dt).divideScalar(denom);
    applyRotVec(dir, _dRot.copy(w).multiplyScalar(dt));

    const y = held(_y[k], k, _y.length).copy(_base).addScaledVector(dir, j.len);
    const prevY = y.y;
    const rested = !heldClear(j.ax, j.az, j.above, y) && rest(y, j.gap, floor, rocks);
    const wood = bark(y, j.gap);
    if (rested || wood) {
      const dy = y.y - _base.y;
      if (rested && !wood && y.y > prevY && Math.abs(dy) < j.len) {
        const hx = y.x - _base.x, hz = y.z - _base.z, hd = Math.hypot(hx, hz);
        const horiz = Math.sqrt(j.len * j.len - dy * dy);
        if (hd > 0) dir.set((hx * horiz) / (hd * j.len), dy / j.len, (hz * horiz) / (hd * j.len));
        else dir.set(horiz / j.len, dy / j.len, 0);
      } else {
        dir.subVectors(y, _base);
        if (dir.lengthSq() === 0) throw new RangeError(`FEELER_ARTICLE_COLLAPSED: article ${k}'s end lies on its base`);
        dir.normalize();
      }
    }
    const turned = clear(_base, dir, k);
    const hit = rested || wood || turned;
    chain.touching[k] = hit;
    y.copy(_base).addScaledVector(dir, j.len);

    if (hit) {
      rotVec(w, _prevDir, dir).divideScalar(dt);
      w.multiplyScalar(keep);
    }
    _base.copy(y);
  }

  chain.socket.copy(socket);
  for (let k = 0; k < n; k++) {
    const v = held(chain.vels[k], k, n).subVectors(held(_y[k], k, _y.length), held(_was[k], k, _was.length)).divideScalar(dt);
    if (held(chain.touching[k], k, chain.touching.length)) v.set(v.x * keep, v.y, v.z * keep);
  }
}

/** Per-article step scratch: length, clearance gap and cached floor bound. */
interface Joint {
  len: number;
  gap: number;
  ax: number;
  az: number;
  above: number;
}

/**
 * Lay a chain's articles from its socket toward where their ends lie, as every frame lays what is
 * drawn when the socket has moved since the last step: each end but the first's put where the
 * ground and the rocks leave room (rest), each article pointed from the end before at its own, its
 * whole tube turned clear (clear), the first's as well, and its end laid at exactly its length.
 *
 * Args:
 *   ys (readonly THREE.Vector3[]): each article's end, at least as many as dirs; moved in place.
 *   socket (THREE.Vector3): where the first article starts.
 *   dirs (readonly THREE.Vector3[]): each article's direction, a unit vector, written.
 *   length (PerArticle): article k's length.
 *   gap (PerArticle): how far clear of what is under it article k's end stays.
 *   floor (Floor): the ground and the rocks' height.
 *   knownClear (Held): which ends are already known clear of the ground and the rocks.
 *   rocks (readonly Obstacle[]): the rocks near it.
 *   clear (Clear): turns an article's whole tube clear of them.
 *   touching (boolean[]): set true for each article that met ground, rock or bark.
 *   bark (Rest): projects ends out of three-dimensional wood.
 *
 * Raises:
 *   RangeError: FEELER_ARTICLE_COLLAPSED where an end lies on the end before it.
 */
export function lay(ys: readonly THREE.Vector3[], socket: THREE.Vector3, dirs: readonly THREE.Vector3[], length: PerArticle, gap: PerArticle,
  floor: Floor, knownClear: Held, rocks: readonly Obstacle[], clear: Clear, touching: boolean[], bark: Rest): void {
  _base.copy(socket);
  dirs.forEach((dir, k) => {
    const y = held(ys[k], k, ys.length);
    const lifted = k > 0 && !knownClear(k, y) && rest(y, gap(k), floor, rocks);
    const wood = k > 0 && bark(y, gap(k));
    dir.subVectors(y, _base);
    if (dir.lengthSq() === 0) throw new RangeError(`FEELER_ARTICLE_COLLAPSED: article ${k}'s end lies on its base`);
    dir.normalize();
    const turned = clear(_base, dir, k);
    if (lifted || wood || turned) touching[k] = true;
    y.copy(_base).addScaledVector(dir, length(k));
    _base.copy(y);
  });
}

/** Whether article k's end at y is already known to stand clear of the ground and the rocks (lay). */
export interface Held { (k: number, y: THREE.Vector3): boolean }

const DOWN = new THREE.Vector3(0, -1, 0), _base = new THREE.Vector3(), _p = new THREE.Vector3();
const _prevDir = new THREE.Vector3(), _desired = new THREE.Vector3(), _err = new THREE.Vector3();
const _grav = new THREE.Vector3(), _dRot = new THREE.Vector3(), _axis = new THREE.Vector3(), _aux = new THREE.Vector3();
const _qStep = new THREE.Quaternion(), _qRel = new THREE.Quaternion();
const _turn = new THREE.Quaternion(), _carried = new THREE.Quaternion();
const _was = Array.from({ length: FEELER_ARTICLES_MAX }, () => new THREE.Vector3());
const _y = Array.from({ length: FEELER_ARTICLES_MAX }, () => new THREE.Vector3());
const _joints: readonly Joint[] = Array.from({ length: FEELER_ARTICLES_MAX }, () => ({ len: 0, gap: 0, ax: 0, az: 0, above: 0 }));
