/**
 * How the feelers move, as state the centipede carries from one step to the next. Each antenna and
 * each ultimate leg is a hierarchical springy bone chain of articles, moved in the world by
 * feeler-physics.ts toward its targets. The target is what the feeler reaches for in the head's
 * frame (the tail's for an ultimate leg): a few sweeps and flicks and a wave running out to the
 * tip, each an oscillator whose phase is integrated, so a change of rate never jumps it.
 *
 * The motion runs on the game's clock (Game.t, seconds of the wall clock simulated), never on the
 * centipede's quicker own clock, in steps of its own of exactly FEELER_STEP: the centipede takes
 * each in the own sub-step it ends in.
 */
import * as THREE from "three";
import { ANTENNA_ARTICLES, FEELER_ARTICLES_MAX, ULTIMATE_ARTICLES } from "./dimensions.js";
import type { Pose } from "./trail.js";
import { held, smoothstep } from "./util.js";

/**
 * Each oscillator's rate on the game clock as a share of the rate it was tuned at when the centipede
 * lived at TEMPO 1: a fifth of the tripled rates the feelers had on the centipede's own clock.
 */
export const FEELER_RATE = 0.6;

/** How many times quicker the antennae work with the animal stopped than at a walk. */
export const BUSY_MAX = 1.4;

/**
 * The step of the game's clock the feelers move in (s), at every frame rate, as how they move depends
 * on the step: one a frame at 60 frames a second, where the centipede takes three of its own, one every
 * other frame at 120. Each step costs the same whatever its length.
 */
export const FEELER_STEP = 1 / 60;

/** How an antenna's reach is shaped, from its root out to its tip. */
export interface Reach {
  /** Its lift at the root, radians above the head's level. */
  readonly pitch: number;
  /** How much more it bends down at each article (rad). */
  readonly droop: number;
  /** What share of 7d94371's sweeps of yaw and pitch it makes at its root. */
  readonly rootSweep: number;
  /** The bend per article (rad at most) that carries the root's sweep on out toward the tip. */
  readonly bend: number;
  /** How far behind the root's sweep the tip's bend comes, radians of its phase over the antenna's length. */
  readonly bendLag: number;
}

/**
 * The animal's reach. 7d94371's was pitch 0.3, droop 0.016, rootSweep 1 and bend 0: held up clear of
 * the ground, with its whole sweep made at the root. So this one is brought down to the ground ahead,
 * which it then feels its way over, and makes half the sweep at the root, the rest bending on out.
 */
export const ANTENNA_REACH: Reach = { pitch: 0.2, droop: 0.022, rootSweep: 0.5, bend: 0.01, bendLag: 1.5 };

/**
 * How much quicker the antennae work at speed v: BUSY_MAX stopped, 1 from a walk up.
 *
 * Args:
 *   v (number): the body's speed.
 *
 * Returns:
 *   number: the factor on every antenna oscillator's rate.
 */
export function busy(v: number): number {
  return 1 + (BUSY_MAX - 1) * (1 - smoothstep(0.1, 0.6, v));
}

/**
 * One kind of feeler's tuning: each oscillator's rate at TEMPO 1 (rad/s) and starting phase, its
 * rotational joint springs' natural frequencies (rad/s) at the base and tip graded geometrically
 * between, per-joint viscous damping ratio, gravity (units/s²), air drag (1/s), ground friction
 * (1/s), and the share of frame turns carried rigidly.
 */
export interface Tuning {
  readonly rates: readonly number[];
  /** The right feeler's starting phases; the left's are their negatives (7d94371's side times each). */
  readonly offsets: readonly number[];
  readonly omegaBase: number;
  readonly omegaTip: number;
  /** Per-joint viscous damping ratio (0 = air drag only, ~0.18–0.25 = springy wave propagation). */
  readonly damping: number;
  readonly gravity: number;
  /** How quickly the air slows every article's angular velocity (1/s). */
  readonly air: number;
  readonly friction: number;
  /**
   * The share of each turn of the frame it is socketed in that the whole feeler is carried round
   * with, 0 to 1: 0 lets the hierarchical bone chain trail purely from its socket.
   */
  readonly carry: number;
}

/** The starting phases of the left feeler then the right. */
function sides(tuning: Tuning): readonly (readonly number[])[] {
  return [tuning.offsets.map(o => -o), tuning.offsets];
}

// The antenna's oscillators and hierarchical bone-chain springs: wave travels monotonically from
// base to tip (~0.13 s lag, ~13% springy overshoot on a 90 deg head turn, settling cleanly).
export const ANTENNA_TUNING: Tuning = {
  rates: [2.4, 5.1, 11, 3.0, 7.3, 5.2, 4.1], offsets: [1.7, 2, 1, 1, 0.5, 1.3, 2.1],
  omegaBase: 140, omegaTip: 80, damping: 0.18, gravity: 1.5, air: 3, friction: 1, carry: 0,
};
// The ultimate leg's: a slow sway of yaw and pitch, with slightly softer spring follow-through.
export const ULTIMATE_TUNING: Tuning = {
  rates: [1.3, 1.7, 2.2, 1.8], offsets: [1, 1, 1, 1],
  omegaBase: 120, omegaTip: 65, damping: 0.22, gravity: 0.5, air: 2.5, friction: 1, carry: 0,
};

/** Radii reachable by freely hinged links, before collision and bend constraints are applied. */
export interface LinkReach { readonly inner: number; readonly outer: number }

/**
 * A bone chain of articles laid end to end from a socket, each a unit direction in the world with
 * angular and end velocities, stepped toward its targets by feeler-physics.ts.
 */
export class Chain {
  /** Each article's direction in the world, a unit vector. */
  readonly dirs: readonly THREE.Vector3[];
  /** Each article's end's linear velocity in the world (units/s). */
  readonly vels: readonly THREE.Vector3[];
  /** Each article's angular velocity in the world (rad/s). */
  readonly angVels: readonly THREE.Vector3[];
  /** Contacts retained by the physical step. */
  readonly touching: boolean[];
  /** Each article's natural frequency (rad/s). */
  readonly omegas: readonly number[];
  /** Where each oscillator has got to. */
  readonly phases: Float64Array;
  readonly tuning: Tuning;
  /** The targets being followed, each a unit vector in the world. */
  readonly targets: readonly THREE.Vector3[];
  /** How the frame it is socketed in (the head's, or the tail's) was turned in the world when it last moved. */
  readonly frame = new THREE.Quaternion();
  /**
   * The last ordinary curve's curl, in the finest steps (feelers.ts, clearChainTargets), where the
   * next curl search starts; null where no curl tried cleared it.
   */
  lift: number | null = 0;
  /** Where its socket stood when it last moved, NaN before it first has (feeler-physics.ts, moveChain). */
  readonly socket = new THREE.Vector3(NaN, NaN, NaN);

  /**
   * A chain at rest along its targets once settle is called.
   *
   * Args:
   *   n (number): its articles.
   *   tuning (Tuning): its oscillators and springs.
   *   start (readonly number[]): each oscillator's starting phase.
   */
  constructor(n: number, tuning: Tuning, start: readonly number[]) {
    this.dirs = Array.from({ length: n }, () => new THREE.Vector3());
    this.vels = Array.from({ length: n }, () => new THREE.Vector3());
    this.angVels = Array.from({ length: n }, () => new THREE.Vector3());
    this.touching = Array.from({ length: n }, () => false);
    this.targets = Array.from({ length: n }, () => new THREE.Vector3());
    this.omegas = Array.from({ length: n }, (_, k) => tuning.omegaBase * Math.pow(tuning.omegaTip / tuning.omegaBase, k / (n - 1)));
    this.tuning = tuning;
    this.phases = Float64Array.from(start);
  }

  /**
   * Advance every oscillator by dt at the given rate factor.
   *
   * Args:
   *   dt (number): seconds of the game clock.
   *   factor (number): what every TEMPO-1 rate is multiplied by.
   */
  advance(dt: number, factor: number): void {
    this.tuning.rates.forEach((r, j) => { this.phases[j] = held(this.phases[j], j, this.phases.length) + r * factor * dt; });
  }

  /**
   * Reach of each suffix, including the empty suffix: shared by selection and curve construction.
   *
   * Args:
   *   length ((k: number) => number): article k's length.
   *
   * Returns:
   *   readonly LinkReach[]: inner and outer reachable radii for each suffix starting at k.
   */
  reaches(length: (k: number) => number): readonly LinkReach[] {
    const spans = Array.from({ length: this.targets.length + 1 }, () => ({ inner: 0, outer: 0 }));
    let sum = 0, longest = 0;
    for (let k = this.targets.length - 1; k >= 0; k--) {
      const l = length(k);
      sum += l; longest = Math.max(longest, l);
      spans[k] = { inner: Math.max(0, 2 * longest - sum), outer: sum };
    }
    return spans;
  }

  /** Put every article on its target, at rest. */
  settle(): void {
    this.dirs.forEach((d, k) => d.copy(held(this.targets[k], k, this.targets.length)));
    for (const w of this.vels) w.set(0, 0, 0);
    for (const w of this.angVels) w.set(0, 0, 0);
    this.touching.fill(false);
  }
}

/** What the feelers reach from in one step. */
export interface FeelerFrame {
  /** The head's pose, for where a rock near it lies. */
  readonly head: Pose;
  readonly headQuat: THREE.Quaternion;
  /** The last segment's attitude, which the ultimate legs reach back from. */
  readonly tailQuat: THREE.Quaternion;
  /** The body's speed. */
  readonly v: number;
  /** How far into the threat posture (0 to 1). */
  readonly rear: number;
}

/** Direction (yaw, pitch) in a frame, +z ahead (or behind, back = -1), turned into the world by q. */
function aim(out: THREE.Vector3, yaw: number, pitch: number, back: number, q: THREE.Quaternion): THREE.Vector3 {
  return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), back * Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(q);
}

/** A sensory goal for one antenna, consumed by the one owner of its target curve below. */
export interface Exploration {
  readonly socket: THREE.Vector3;
  target: THREE.Vector3 | null;
  /** Smooth engagement blend in [0, 1] when target is present (1 reaches the exact point). */
  weight: number;
  tap: number;
  spread: number;
}

/** Both antennae and both ultimate legs, owned by one centipede. */
export class Feelers {
  /** Left then right. */
  readonly antennae: readonly Chain[] = sides(ANTENNA_TUNING).map(p => new Chain(ANTENNA_ARTICLES, ANTENNA_TUNING, p));
  /** Left then right. */
  readonly ultimate: readonly Chain[] = sides(ULTIMATE_TUNING).map(p => new Chain(ULTIMATE_ARTICLES, ULTIMATE_TUNING, p));
  private readonly rate: number;
  private readonly reach: Reach;

  /**
   * Feelers whose oscillators run at rate times their TEMPO-1 rates, the antennae reaching as `reach` shapes them.
   *
   * Args:
   *   rate (number): FEELER_RATE for the animal; 0 holds every oscillator still.
   *   reach (Reach): ANTENNA_REACH for the animal.
   */
  constructor(rate: number, reach: Reach) {
    this.rate = rate;
    this.reach = reach;
  }

  /** Every chain, the antennae then the ultimate legs. */
  get chains(): readonly Chain[] { return [...this.antennae, ...this.ultimate]; }

  /**
   * The first half of a step of dt of the game clock: the oscillators advance and every target is
   * worked from the head and tail as they now are. A step of 0 only aims.
   *
   * Args:
   *   dt (number): seconds of the game clock.
   *   f (FeelerFrame): the head and tail at the end of the step.
   */
  aim(dt: number, f: FeelerFrame): void {
    const b = busy(f.v);
    for (const c of this.antennae) c.advance(dt, this.rate * b);
    for (const c of this.ultimate) c.advance(dt, this.rate);
    this.antennae.forEach((c, sIdx) => { aimAntenna(c, 2 * sIdx - 1, f, this.reach); });
    this.ultimate.forEach((c, sIdx) => { aimUltimate(c, 2 * sIdx - 1, f); });
  }

  /**
   * Apply sensory goals to the cleared ordinary antenna curves, with the root held and the whole
   * free chain bending smoothly toward a tap, search sweep or reachable obstacle.
   *
   * Args:
   *   f (FeelerFrame): current head and tail poses.
   *   goals (readonly Exploration[]): left and right sensory goals.
   *   length ((k: number) => number): article k's length.
   */
  explore(f: FeelerFrame, goals: readonly Exploration[], length: (k: number) => number): void {
    this.antennae.forEach((chain, side) => {
      const goal = held(goals[side], side, goals.length);
      chain.targets.forEach((dir, k) => {
        if (k === 0) return;
        const share = smoothstep(0, 0.45, k / chain.targets.length);
        dir.applyAxisAngle(f.head.up, goal.spread * share);
        dir.applyAxisAngle(f.head.right, goal.tap * share);
      });
      if (goal.target !== null && goal.weight > 0) reachTarget(chain, goal.socket, goal.target, length, f, goal.weight);
    });
  }

  /** Put every article at rest on its target, as a fresh animal stands. */
  settle(): void {
    for (const c of this.chains) c.settle();
  }
}

/**
 * Evaluate the planar coordinates (x along chord, y along bow) of a constant-curvature polygonal
 * arch of half-angle phi over articles 1..n-1 with lengths `lens` and total length `total`.
 */
function archSpan(lens: readonly number[], mids: readonly number[], phi: number): readonly [number, number] {
  let x = 0, y = 0;
  for (let i = 0; i < lens.length; i++) {
    const len = held(lens[i], i, lens.length), s = held(mids[i], i, mids.length);
    const a = phi * (1 - 2 * s);
    x += len * Math.cos(a);
    y += len * Math.sin(a);
  }
  return [x, y];
}

/**
 * Fit the one target curve smoothly across ALL free articles `k = 1..n-1` with article 0 held.
 * Instead of leaving proximal articles untouched until a sharp hairpin fold near the tip, this
 * distributes curvature uniformly as a smooth circular arch in the natural sway/upper plane from
 * article 0's end to `target`, hitting `target` to floating-point precision when `weight === 1`
 * and blending smoothly from the ordinary curve when `0 < weight < 1`.
 *
 * Args:
 *   chain (Chain): target curve modified in place; physical state untouched.
 *   socket (THREE.Vector3): article 0's base.
 *   target (THREE.Vector3): reachable 3D goal point.
 *   length ((k: number) => number): article k's length.
 *   f (FeelerFrame): head frame providing the fallback arch plane on collinear targets.
 *   weight (number): blend share in (0, 1] from ordinary curve to full smooth reach.
 *
 * Raises:
 *   Error: FEELER_TARGET_UNREACHABLE when `target` lies outside the free articles' reach.
 *   RangeError: FEELER_TARGET_UNCONVERGED before publishing a curve whose endpoint is uncertified.
 */
export function reachTarget(chain: Chain, socket: THREE.Vector3, target: THREE.Vector3,
  length: (k: number) => number, f: FeelerFrame, weight = 1): void {
  const n = chain.targets.length, spans = chain.reaches(length);
  const { inner: near, outer: far } = held(spans[1], 1, spans.length);
  _rootEnd.copy(socket).addScaledVector(held(chain.targets[0], 0, n), length(0));
  _chord.subVectors(target, _rootEnd);
  const d = _chord.length();
  if (d > far + 1e-9 || d < near - 1e-9) throw new Error("FEELER_TARGET_UNREACHABLE: remaining articles cannot reach the sensory goal");

  const m = n - 1;
  const lens: number[] = [], mids: number[] = [];
  let cum = 0;
  for (let k = 1; k < n; k++) {
    const len = length(k);
    lens.push(len);
    mids.push((cum + 0.5 * len) / far);
    cum += len;
  }

  // Unit chord direction from held root end to goal (head.fwd if target coincides with root end).
  if (d > 1e-12) _chord.divideScalar(d);
  else _chord.copy(f.head.fwd);

  // Pick a smooth arch plane from the ordinary curve's offset plus a gentle upward bias so near
  // targets arch over the ground rather than bowing down into soil.
  _midPos.set(0, 0, 0);
  _walkPos.set(0, 0, 0);
  for (let k = 1; k < n; k++) {
    _walkPos.addScaledVector(held(chain.targets[k], k, n), held(lens[k - 1], k - 1, m));
    _midPos.add(_walkPos);
  }
  _midPos.divideScalar(m);
  _bow.copy(_midPos).addScaledVector(f.head.up, 0.25 * far);
  _bow.addScaledVector(_chord, -_bow.dot(_chord));
  if (_bow.lengthSq() < 1e-12) {
    const pole = Math.abs(_chord.dot(f.head.up)) < 0.9 ? f.head.up : f.head.right;
    _bow.copy(pole).addScaledVector(_chord, -pole.dot(_chord));
  }
  _bow.normalize();

  // Solve for the uniform curvature half-angle phi whose discrete polygon spans distance d.
  let phi = 0, tilt = 0, residual = 0;
  if (d < far - 1e-12) {
    let lo = 0, hi = Math.PI;
    for (let it = 0; it < 42; it++) {
      const mid = 0.5 * (lo + hi);
      const [sx, sy] = archSpan(lens, mids, mid);
      if (Math.hypot(sx, sy) > d) lo = mid; else hi = mid;
    }
    phi = 0.5 * (lo + hi);
    const [sx, sy] = archSpan(lens, mids, phi);
    tilt = Math.atan2(sy, sx);
    residual = Math.abs(Math.hypot(sx, sy) - d);
  }

  // Planar unit directions (dx[i], dy[i]) in the (chord, bow) plane.
  const dx: number[] = [], dy: number[] = [];
  for (let i = 0; i < m; i++) {
    const a = phi * (1 - 2 * held(mids[i], i, m)) - tilt;
    dx.push(Math.cos(a));
    dy.push(Math.sin(a));
  }
  // For tapered chains near d -> 0 (d < archSpan(pi)), refine the smooth circle in-plane with
  // bounded planar FABRIK. Admission to [inner, far] is geometric feasibility, not a promise
  // of numerical convergence; refusal below preserves the preceding target curve.
  if (residual > 1e-10 && m >= 2) {
    const px = new Float64Array(m + 1), py = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const len = held(lens[i], i, m);
      px[i + 1] = held(px[i], i, m + 1) + len * held(dx[i], i, m);
      py[i + 1] = held(py[i], i, m + 1) + len * held(dy[i], i, m);
    }
    let converged = false;
    for (let it = 0; it < 64; it++) {
      px[m] = d; py[m] = 0;
      for (let i = m - 1; i >= 0; i--) {
        const len = held(lens[i], i, m);
        const rx = held(px[i], i, m + 1) - held(px[i + 1], i + 1, m + 1);
        const ry = held(py[i], i, m + 1) - held(py[i + 1], i + 1, m + 1);
        const r = Math.hypot(rx, ry);
        const s = r > 0 ? len / r : 0;
        px[i] = held(px[i + 1], i + 1, m + 1) + (r > 0 ? rx * s : -len);
        py[i] = held(py[i + 1], i + 1, m + 1) + (r > 0 ? ry * s : 0);
      }
      px[0] = 0; py[0] = 0;
      for (let i = 0; i < m; i++) {
        const len = held(lens[i], i, m);
        const rx = held(px[i + 1], i + 1, m + 1) - held(px[i], i, m + 1);
        const ry = held(py[i + 1], i + 1, m + 1) - held(py[i], i, m + 1);
        const r = Math.hypot(rx, ry);
        const s = r > 0 ? len / r : 0;
        px[i + 1] = held(px[i], i, m + 1) + (r > 0 ? rx * s : len);
        py[i + 1] = held(py[i], i, m + 1) + (r > 0 ? ry * s : 0);
      }
      if (Math.hypot(held(px[m], m, m + 1) - d, held(py[m], m, m + 1)) < 1e-12) { converged = true; break; }
    }
    if (!converged) throw new RangeError("FEELER_TARGET_UNCONVERGED: reach closure did not meet endpoint tolerance");
    for (let i = 0; i < m; i++) {
      const len = held(lens[i], i, m);
      dx[i] = (held(px[i + 1], i + 1, m + 1) - held(px[i], i, m + 1)) / len;
      dy[i] = (held(py[i + 1], i + 1, m + 1) - held(py[i], i, m + 1)) / len;
    }
  }

  // Certify the final normalized 3D full-reach endpoint before applying any blend; never publish an
  // unconverged closure silently.
  _planeNormal.crossVectors(_chord, _bow).normalize();
  const blend = Math.max(0, Math.min(1, weight));
  _walkPos.copy(_rootEnd);
  for (let k = 1; k < n; k++) {
    const arch = held(_arch[k], k, _arch.length);
    arch.copy(_chord).multiplyScalar(held(dx[k - 1], k - 1, m)).addScaledVector(_bow, held(dy[k - 1], k - 1, m)).normalize();
    _walkPos.addScaledVector(arch, held(lens[k - 1], k - 1, m));
  }
  if (_walkPos.distanceTo(target) > 1e-7) throw new RangeError("FEELER_TARGET_UNCONVERGED: reconstructed reach endpoint missed target");
  for (let k = 1; k < n; k++) {
    const dir = held(chain.targets[k], k, n);
    const arch = held(_arch[k], k, _arch.length);
    if (blend >= 1) {
      dir.copy(arch);
    } else {
      const dot = Math.max(-1, Math.min(1, dir.dot(arch)));
      if (dot > 1 - 1e-12) continue;
      if (dot < -1 + 1e-12) {
        _rotQ.setFromAxisAngle(_planeNormal, Math.PI * blend);
      } else {
        _rotQ.setFromUnitVectors(dir, arch);
        _rotQ.slerp(_idQ, 1 - blend);
      }
      dir.applyQuaternion(_rotQ).normalize();
    }
  }
}

const _rootEnd = new THREE.Vector3(), _chord = new THREE.Vector3(), _bow = new THREE.Vector3();
const _midPos = new THREE.Vector3(), _walkPos = new THREE.Vector3();
const _arch = Array.from({ length: FEELER_ARTICLES_MAX }, () => new THREE.Vector3());
const _planeNormal = new THREE.Vector3(), _rotQ = new THREE.Quaternion(), _idQ = new THREE.Quaternion();

/** An antenna's oscillator curve: swept to its side and streaming back at a run, before sensory goals. */
function aimAntenna(c: Chain, side: number, f: FeelerFrame, reach: Reach): void {
  const rear = f.rear;
  const stream = smoothstep(1.5, 3.5, f.v);
  const p = (j: number): number => Math.sin(held(c.phases[j], j, c.phases.length));
  let yaw = side * (0.45 + 0.15 * stream) + reach.rootSweep * (0.4 * p(0) + 0.18 * p(1) + 0.07 * p(2));
  yaw += side * 0.3 * rear;
  let pitch = reach.pitch + reach.rootSweep * (0.18 * p(3) + 0.08 * p(4)) + 0.5 * rear - 0.12 * stream;
  c.targets.forEach((t, k) => {
    aim(t, yaw, pitch, 1, f.headQuat);
    // a wave travels out along the antenna, larger toward the tip, and the root's sweep bends on out after it
    const wave = 0.3 + k / ANTENNA_ARTICLES, along = k / ANTENNA_ARTICLES;
    yaw += side * 0.006 + 0.07 * wave * Math.sin(held(c.phases[5], 5, c.phases.length) - k * 0.33) + reach.bend * Math.sin(held(c.phases[0], 0, c.phases.length) - reach.bendLag * along);
    pitch -= reach.droop + 0.045 * wave * Math.sin(held(c.phases[6], 6, c.phases.length) - k * 0.29) + reach.bend * Math.sin(held(c.phases[3], 3, c.phases.length) - reach.bendLag * along);
  });
}

/** An ultimate leg's targets: held out behind, a little apart and off the ground; raised and spread when reared. */
function aimUltimate(c: Chain, side: number, f: FeelerFrame): void {
  const rear = f.rear;
  let yaw = side * (0.3 + 0.25 * rear + 0.05 * Math.sin(held(c.phases[0], 0, c.phases.length)));
  let pitch = 0.16 + 0.35 * rear + 0.04 * Math.sin(held(c.phases[1], 1, c.phases.length));
  c.targets.forEach((t, k) => {
    aim(t, yaw, pitch, -1, f.tailQuat);
    yaw += side * 0.004 + 0.03 * Math.sin(held(c.phases[2], 2, c.phases.length) - k * 0.25);
    pitch -= 0.011 - 0.02 * Math.sin(held(c.phases[3], 3, c.phases.length) - k * 0.2);
  });
}
