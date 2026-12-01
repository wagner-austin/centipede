/**
 * Rotational feeler springs (src/feeler-physics.ts) against independent mechanical expectations.
 * In the small-angle, undamped-joint limit, backward Euler for angular displacement d and natural
 * frequency ω, with air slowing the prior angular velocity by e^(-air h), gives
 *
 *   d(n+1) = (d(n) + e^(-air h) (d(n) - d(n-1))) / (1 + (ω h)²),
 *
 * and gravitational torque gives tan(theta) = g / (ω² length) at equilibrium. The other parts are checked by hand:
 * a rock's stepped sides and tops, the share of the frame's turn carried, friction on what rests on
 * the ground and not on what left it, and the span between two articles held as their targets lay it.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Chain, FEELER_STEP, reachTarget, type Tuning } from "../src/feeler-motion.js";
import { LIFT_MAX, lay, moveChain, rest, type Clear, type Floor } from "../src/feeler-physics.js";
import type { Obstacle } from "../src/rocks.js";
import { newPose } from "../src/trail.js";
import { held } from "../src/util.js";

const H = FEELER_STEP, LEN = 0.1, NONE: readonly Obstacle[] = [], OPEN: Floor = () => -Infinity;

/** A tuning with no oscillators: every article's spring at omega, with joint damping ratio `damping`. */
function tuned(omega: number, air: number, gravity: number, friction: number, carry: number, damping = 0): Tuning {
  return { rates: [], offsets: [], omegaBase: omega, omegaTip: omega, damping, gravity, air, friction, carry };
}

/** A chain of n articles at rest along +z from the origin, its targets along it too. */
function straight(n: number, tuning: Tuning): Chain {
  const chain = new Chain(n, tuning, []);
  for (const t of chain.targets) t.set(0, 0, 1);
  chain.settle();
  return chain;
}

/**
 * Step a chain socketed at the origin in a still frame, LEN long an article, gap gap, over floor.
 * Every floor stepped over here is level, so the most it stands anywhere about a point is its height there.
 */
function step(chain: Chain, floor: Floor = OPEN, gap = 0, frame = new THREE.Quaternion()): void {
  moveChain(chain, new THREE.Vector3(), frame, H, () => LEN, () => gap, floor, (x, z) => floor(x, z), NONE, () => false, () => false);
}

/** Where each article's end lies, laid from the origin. */
function ends(chain: Chain): THREE.Vector3[] {
  const p = new THREE.Vector3();
  return chain.dirs.map(d => p.addScaledVector(d, LEN).clone());
}

/** The yaw of a direction about +y from +z. */
const yaw = (d: THREE.Vector3): number => Math.atan2(d.x, d.z);

describe.each([[35, 0, false], [80, 3, false], [20, 12, false], [35, 0, true], [80, 3, true], [20, 12, true]] as const)(
  "an article of natural frequency %s rad/s, in air of %s/s, sensory reach %s", (omega, air, reaching) => {
  test("swings to a target turned 0.01 rad as backward Euler steps the damped spring, the first held in its socket", () => {
    const turn = 0.01, chain = straight(2, tuned(omega, air, 0, 0, 0, 0));
    if (reaching) {
      const endpoint = new THREE.Vector3(LEN * Math.sin(turn), 0, LEN + LEN * Math.cos(turn));
      reachTarget(chain, new THREE.Vector3(), endpoint, () => LEN,
        { head: newPose(), headQuat: new THREE.Quaternion(), tailQuat: new THREE.Quaternion(), v: 0, rear: 0 }, 1);
    } else held(chain.targets[1], 1, chain.targets.length).set(Math.sin(turn), 0, Math.cos(turn));
    const k2 = (omega * H) * (omega * H), keep = Math.exp(-air * H);
    // released from rest: the offset from the target is -turn now and was the step before
    let before = -turn, now = -turn, worst = 0;
    for (let n = 0; n < 90; n++) {
      step(chain);
      const next = (now + keep * (now - before)) / (1 + k2);
      // the offset across the article is LEN sin of the angle, which is the angle to 1e-5 of itself here
      worst = Math.max(worst, Math.abs(yaw(held(chain.dirs[1], 1, chain.dirs.length)) - turn - next));
      before = now;
      now = next;
      expect(held(chain.dirs[0], 0, chain.dirs.length).distanceTo(held(chain.targets[0], 0, chain.targets.length))).toBeLessThan(1e-15);
    }
    // what is left is second order in the 0.01 rad turn (the article moves on its circle, not across
    // it): measured 2026-11-28, 6e-7 rad at most, where a spring of 1.01 ω puts it 1e-4 rad off
    expect(worst).toBeLessThan(1e-5);
  });
});

test("a swinging chain, settled, is at rest on its targets: its motion is stopped as well as put back, so it stays there", () => {
  // no gravity, friction or carry, so nothing but the chain's own motion moves it once it is on its
  // targets: a chain put back with its velocity kept would swing on off them
  const n = 6, chain = straight(n, tuned(35, 0, 0, 0, 0, 0));
  chain.targets.forEach((t, k) => t.set(Math.sin(0.3 * k), 0.2, Math.cos(0.3 * k)).normalize());
  for (let i = 0; i < 20; i++) step(chain);
  expect(Math.max(...chain.vels.map(w => w.length()))).toBeGreaterThan(1e-3);
  chain.settle();
  chain.dirs.forEach((d, k) => { expect(d.toArray()).toStrictEqual(held(chain.targets[k], k, chain.targets.length).toArray()); });
  chain.vels.forEach(w => { expect(w.toArray()).toStrictEqual([0, 0, 0]); });
  for (let i = 0; i < 200; i++) step(chain);
  chain.dirs.forEach((d, k) => { expect(d.distanceTo(held(chain.targets[k], k, chain.targets.length))).toBeLessThan(1e-12); });
});

test("an article whose targets fold it straight back onto the end two before it stays folded, as its targets lay it", () => {
  // at rest along +z, +z and -z from the origin, its targets the same: the ends lie at 0.1, 0.2 and
  // 0.1 along z, each exact in binary as 0.2 = 2 (0.1) and 0.2 - 0.1 = 0.1, so the third end lies
  // exactly on the first. Every pull and length already holds, and the third's span from the first
  // is nil as its targets lay it, with no line along which to put it right: the step moves nothing
  const chain = new Chain(3, tuned(35, 0, 0, 0, 0, 0), []);
  held(chain.targets[0], 0, chain.targets.length).set(0, 0, 1);
  held(chain.targets[1], 1, chain.targets.length).set(0, 0, 1);
  held(chain.targets[2], 2, chain.targets.length).set(0, 0, -1);
  chain.settle();
  for (let i = 0; i < 3; i++) step(chain);
  expect(chain.dirs.map(d => d.toArray())).toStrictEqual([[0, 0, 1], [0, 0, 1], [0, 0, -1]]);
  expect(chain.vels.map(v => v.toArray())).toStrictEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
});

test("an article of no length, its end on its base, has no direction, and the step refuses it", () => {
  // the second article no length long: its end lies on the first's, every pass leaves it there, as
  // no pull or length has a line to move it along, and lay refuses an article with no direction
  const chain = straight(2, tuned(35, 0, 0, 0, 0, 0));
  expect(() => {
    moveChain(chain, new THREE.Vector3(), new THREE.Quaternion(), H, k => (k === 0 ? LEN : 0), () => 0, OPEN, () => -Infinity, NONE, () => false, () => false);
  }).toThrow(new RangeError("FEELER_ARTICLE_COLLAPSED: article 1's end lies on its base"));
});

test("a step holds the first article on its target turned clear, and pulls the next toward its target from there", () => {
  // two articles at rest along +z, their targets along it too, and the first's turned straight up
  // by clear: held where its target lay, (0, 0, LEN), the second would already be on its target,
  // left at (0, 0, 2 LEN) and laid from (0, LEN, 0) pointing (0, -1, 2) / sqrt 5; pulled toward
  // (0, LEN, LEN) from the turned end, it rises off that line
  const chain = straight(2, tuned(80, 0, 0, 0, 0, 0));
  const up: Clear = (_base, dir, k) => { if (k !== 0) return false; dir.set(0, 1, 0); return true; };
  moveChain(chain, new THREE.Vector3(), new THREE.Quaternion(), H, () => LEN, () => 0, OPEN, () => -Infinity, NONE, up, () => false);
  expect(held(chain.dirs[0], 0, chain.dirs.length).toArray()).toStrictEqual([0, 1, 0]);
  expect(held(chain.dirs[1], 1, chain.dirs.length).y).toBeGreaterThan(-1 / Math.sqrt(5) + 0.05);
});

test("an article held out level comes to rest tilted down where its spring's pull across it holds gravity's", () => {
  // the span's own spring all but gone (0.001 rad/s), so only the article's spring holds it. At rest
  // at a tilt θ below its level target, the end LEN from its base, the spring pulls it ω² LEN sin θ
  // round its circle and gravity g cos θ the other way: tan θ = g / (ω² LEN), the end LEN sin θ down
  for (const [omega, gravity] of [[35, 1.5], [20, 0.5]] as const) {
    const chain = straight(2, tuned(omega, 8, gravity, 0, 0, 0));
    for (let n = 0; n < 600; n++) step(chain);
    const points = ends(chain);
    const end = held(points[1], 1, points.length);
    // the first article lies level along +z, so the second's end is LEN sin θ below the level
    expect(end.y).toBeCloseTo(-LEN * Math.sin(Math.atan(gravity / (omega * omega * LEN))), 10);
    expect(Math.abs(end.x)).toBeLessThan(1e-12);
    chain.vels.forEach(v => { expect(v.length()).toBeLessThan(1e-9); });
  }
});

describe("the share of its frame's turn a chain is carried round by", () => {
  /** A chain of four articles, swinging (its ends' angular velocities set), and the frame it is socketed in. */
  function swinging(carry: number): Chain {
    const chain = straight(4, tuned(30, 2, 1, 0, carry, 0.2));
    chain.angVels.forEach((w, k) => w.set(0.3 * k, -0.2, 0.1));
    chain.targets.forEach((t, k) => t.set(0.2 * k, 0.1, 1).normalize());
    return chain;
  }
  const about = (angle: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  const state = (c: Chain): number[] => [...c.dirs, ...c.vels, ...c.angVels].flatMap(v => v.toArray());

  test("is all of a turn when carry is 1: the same as the chain already turned so, its frame with it", () => {
    const carried = swinging(1), turned = swinging(1), q = about(0.4);
    for (const v of [...turned.dirs, ...turned.vels, ...turned.angVels]) v.applyQuaternion(q);
    turned.frame.copy(q);
    step(carried, OPEN, 0, q);
    step(turned, OPEN, 0, q);
    state(carried).forEach((x, k) => { const expected = state(turned); expect(x).toBeCloseTo(held(expected[k], k, expected.length), 12); });
  });

  test("is half a turn when carry is 0.5, so twice the turn carries it as far as a whole carry of the turn", () => {
    const half = swinging(0.5), whole = swinging(1);
    step(half, OPEN, 0, about(0.6));
    step(whole, OPEN, 0, about(0.3));
    state(half).forEach((x, k) => { const expected = state(whole); expect(x).toBeCloseTo(held(expected[k], k, expected.length), 12); });
  });

  test("is measured from the frame it was last stepped in, so a frame held still carries it no further", () => {
    const stationary = swinging(1), once = swinging(1), q = about(0.5);
    step(stationary, OPEN, 0, q);
    step(stationary, OPEN, 0, q);
    once.frame.copy(q);
    for (const v of [...once.dirs, ...once.vels, ...once.angVels]) v.applyQuaternion(q);
    step(once, OPEN, 0, q);
    step(once, OPEN, 0, q);
    state(stationary).forEach((x, k) => { const expected = state(once); expect(x).toBeCloseTo(held(expected[k], k, expected.length), 12); });
  });
});

describe("what lies on the ground", () => {
  const ground: Floor = () => -0.05, gap = 0.01;
  function lying(friction: number): Chain {
    const chain = straight(5, tuned(40, 0, 0, friction, 0, 0.2));
    chain.targets.forEach((t, k) => { if (k >= 2) t.set(0, -1, 1).normalize(); });
    chain.settle();
    chain.angVels.forEach(w => w.set(0, 4, 0));
    return chain;
  }

  test("is slowed across the ground by e^(-friction h), and nothing else is", () => {
    const free = lying(0), restrained = lying(5), keep = Math.exp(-5 * H);
    step(free, ground, gap);
    step(restrained, ground, gap);
    const e = ends(free);
    let lies = 0, clear = 0;
    free.vels.forEach((v, k) => {
      const w = held(restrained.vels[k], k, restrained.vels.length), touching = held(e[k], k, e.length).y < -0.05 + gap + 1e-3;
      if (touching) lies++; else clear++;
      if (k > 0) expect(v.x).not.toBe(0);
      expect(w.x).toBeCloseTo(touching ? v.x * keep : v.x, 12);
      expect(w.z).toBeCloseTo(touching ? v.z * keep : v.z, 12);
      expect(w.y).toBeCloseTo(v.y, 12);
    });
    expect(lies).toBeGreaterThan(0);
    expect(clear).toBeGreaterThan(1);
    for (const p of e) expect(p.y).toBeGreaterThan(-0.05 + gap - 1e-4);
  });

  test("an end initially rotating toward the ground but finally clear is not slowed by ground friction", () => {
    // Initial angular motion alone would take +Z below the floor: rotation about +X lowers y.
    expect(-LEN * Math.sin(60 * H)).toBeLessThan(-0.02 + gap);
    const ground2: Floor = () => -0.02;
    const make = (friction: number): Chain => {
      const chain = straight(2, tuned(400, 0, 0, friction, 0, 0));
      held(chain.targets[1], 1, chain.targets.length).set(0, 1, 0);
      held(chain.angVels[1], 1, chain.angVels.length).set(60, 0, 0);
      return chain;
    };
    const free = make(0), restrained = make(1000);
    step(free, ground2, gap);
    step(restrained, ground2, gap);
    const points = ends(free);
    expect(held(points[1], 1, points.length).y).toBeGreaterThan(-0.02 + gap + 1e-3);
    expect(held(restrained.vels[1], 1, restrained.vels.length).toArray()).toStrictEqual(held(free.vels[1], 1, free.vels.length).toArray());
  });
});

test("rotational springs open a folded chain to its target spans when stiff and retain the fold when soft", () => {
  const about = (deg: number): THREE.Vector3 => new THREE.Vector3(Math.sin(deg * Math.PI / 180), 0, Math.cos(deg * Math.PI / 180));
  const folded = (omega: number): Chain => {
    const chain = straight(3, tuned(omega, 20, 0, 0, 0, 0.2));
    [0, 150, 300].forEach((deg, k) => { held(chain.dirs[k], k, chain.dirs.length).copy(about(deg)); });
    [0, 60, 120].forEach((deg, k) => { held(chain.targets[k], k, chain.targets.length).copy(about(deg)); });
    return chain;
  };
  const hard = folded(1e4), off = folded(0.001);
  for (let n = 0; n < 120; n++) { step(hard); step(off); }
  const span = (c: Chain, k: number): number => {
    const points = ends(c), end = held(points[k], k, points.length);
    if (k === 1) return end.distanceTo(new THREE.Vector3());
    const earlier = ends(c);
    return end.distanceTo(held(earlier[k - 2], k - 2, earlier.length));
  };
  for (const k of [1, 2]) expect(span(hard, k)).toBeCloseTo(Math.sqrt(3) * LEN, 6);
  for (const k of [1, 2]) expect(span(off, k)).toBeCloseTo(2 * LEN * Math.cos(75 * Math.PI / 180), 4);
});

test("a head turn propagates monotonically as a springy wave from base through mid-shaft to tip", () => {
  const n = 40;
  const tuning: Tuning = { rates: [], offsets: [], omegaBase: 140, omegaTip: 80, damping: 0.18, gravity: 0, air: 3, friction: 0, carry: 0 };
  const chain = straight(n, tuning);
  const series: number[][] = Array.from({ length: n }, () => [0]);
  const turn = Math.PI / 2, turnTime = 0.25;
  for (let s = 1; s <= 120; s++) {
    const a = turn * Math.min(1, (s * H) / turnTime);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
    for (const t of chain.targets) t.set(Math.sin(a), 0, Math.cos(a));
    step(chain, OPEN, 0, q);
    for (let k = 0; k < n; k++) held(series[k], k, n).push(yaw(held(chain.dirs[k], k, n)) / turn);
  }
  const halfTime = (xs: readonly number[]): number => {
    const i = xs.findIndex(v => v >= 0.5);
    const a = held(xs[i - 1], i - 1, xs.length), b = held(xs[i], i, xs.length);
    return (i - 1 + (0.5 - a) / (b - a)) * H;
  };
  const h0 = halfTime(held(series[0], 0, n));
  const h10 = halfTime(held(series[10], 10, n));
  const h20 = halfTime(held(series[20], 20, n));
  const h30 = halfTime(held(series[30], 30, n));
  const h39 = halfTime(held(series[39], 39, n));
  expect(h10).toBeGreaterThan(h0);
  expect(h20).toBeGreaterThan(h10);
  expect(h30).toBeGreaterThan(h20);
  expect(h39).toBeGreaterThan(h30);
  // Genuinely springy follow-through (>5% overshoot) while bounded under 25%.
  const tipMax = Math.max(...held(series[39], 39, n));
  expect(tipMax).toBeGreaterThan(1.05);
  expect(tipMax).toBeLessThan(1.25);
});

test("out-of-plane parent deflection preserves the target relative bend angle", () => {
  // Parent target +Z, child target +X (90 deg bend). Deflecting the held parent out of plane to +Y
  // via clear must transport the child's rest bend to 90 deg from +Y (dot 0), not collapse it to 0.
  const chain = straight(2, tuned(400, 10, 0, 0, 0, 0.2));
  held(chain.targets[0], 0, 2).set(0, 0, 1);
  held(chain.targets[1], 1, 2).set(1, 0, 0);
  const toY: Clear = (_base, dir, k) => { if (k !== 0) return false; dir.set(0, 1, 0); return true; };
  for (let i = 0; i < 60; i++) {
    moveChain(chain, new THREE.Vector3(), new THREE.Quaternion(), H, () => LEN, () => 0, OPEN, () => -Infinity, NONE, toY, () => false);
  }
  const d0 = held(chain.dirs[0], 0, 2), d1 = held(chain.dirs[1], 1, 2);
  expect(d0.toArray()).toStrictEqual([0, 1, 0]);
  expect(Math.abs(d0.dot(d1))).toBeLessThan(1e-6);
});

test("an exact antipodal parent flip preserves the target relative bend angle", () => {
  // Antipodal parent flip (+Z -> -Z) also preserves the 90 deg bend (dot 0).
  const flipped = straight(2, tuned(400, 10, 0, 0, 0, 0.2));
  held(flipped.targets[0], 0, 2).set(0, 0, 1);
  held(flipped.targets[1], 1, 2).set(1, 0, 0);
  const toNegZ: Clear = (_base, dir, k) => { if (k !== 0) return false; dir.set(0, 0, -1); return true; };
  for (let i = 0; i < 60; i++) {
    moveChain(flipped, new THREE.Vector3(), new THREE.Quaternion(), H, () => LEN, () => 0, OPEN, () => -Infinity, NONE, toNegZ, () => false);
  }
  expect(Math.abs(held(flipped.dirs[0], 0, 2).dot(held(flipped.dirs[1], 1, 2)))).toBeLessThan(1e-6);
});

test("a near-antipodal parent deflection retains its defined rotation axis", () => {
  // Near-antipodal parent deflection (+Z -> (5e-7, 0, -sqrt(1 - 2.5e-13))) uses the exact defined
  // shortest-arc axis rather than a finite-cone antipode fallback, preserving v.dot(out) === 0.
  const nearFlip = straight(2, tuned(400, 10, 0, 0, 0, 0.2));
  held(nearFlip.targets[0], 0, 2).set(0, 0, 1);
  held(nearFlip.targets[1], 1, 2).set(1, 0, 0);
  const nearDir = new THREE.Vector3(5e-7, 0, -Math.sqrt(1 - 2.5e-13));
  const toNear: Clear = (_base, dir, k) => { if (k !== 0) return false; dir.copy(nearDir); return true; };
  for (let i = 0; i < 60; i++) {
    moveChain(nearFlip, new THREE.Vector3(), new THREE.Quaternion(), H, () => LEN, () => 0, OPEN, () => -Infinity, NONE, toNear, () => false);
  }
  expect(Math.abs(held(nearFlip.dirs[0], 0, 2).dot(held(nearFlip.dirs[1], 1, 2)))).toBeLessThan(1e-12);
});

test("restoring spring response is continuous across a quarter turn (pi/2) with no finite jump", () => {
  const stepAngle = (theta: number): number => {
    const chain = straight(2, tuned(40, 0, 0, 0, 0, 0));
    held(chain.dirs[1], 1, 2).set(Math.sin(theta), 0, Math.cos(theta));
    step(chain);
    return held(chain.angVels[1], 1, 2).length();
  };
  const eps = 1e-4;
  const below = stepAngle(Math.PI / 2 - eps);
  const at = stepAngle(Math.PI / 2);
  const above = stepAngle(Math.PI / 2 + eps);
  expect(Math.abs(below - at)).toBeLessThan(1e-4);
  expect(Math.abs(above - at)).toBeLessThan(1e-4);
});

test("an exact half-turn about an X-aligned article has finite spring torque and root velocity", () => {
  const omega = 40, chain = straight(2, tuned(omega, 0, 0, 0, 0));
  // +X to -X uses +Z as the deterministic half-turn axis. The free article's restoring
  // magnitude is 2, so backward Euler gives w = 2 h omega² / (1 + h² omega²).
  held(chain.dirs[1], 1, 2).set(1, 0, 0);
  held(chain.targets[1], 1, 2).set(-1, 0, 0);
  step(chain);
  const w = 2 * H * omega * omega / (1 + H * H * omega * omega);
  expect(held(chain.angVels[1], 1, 2).toArray()).toEqual([0, 0, expect.closeTo(w, 12)]);
  expect(held(chain.dirs[1], 1, 2).toArray()).toEqual([expect.closeTo(Math.cos(w * H), 12), expect.closeTo(Math.sin(w * H), 12), 0]);
  const root = straight(2, tuned(omega, 0, 0, 0, 0));
  held(root.dirs[0], 0, 2).set(1, 0, 0);
  held(root.targets[0], 0, 2).set(-1, 0, 0);
  step(root);
  expect(held(root.dirs[0], 0, 2).toArray()).toEqual([-1, 0, 0]);
  expect(held(root.angVels[0], 0, 2).toArray()).toEqual([0, 0, expect.closeTo(Math.PI / H, 12)]);
});

test("a vertical article lifted partway by a floor retains length and lies on that floor", () => {
  const chain = straight(2, tuned(40, 0, 0, 0, 0));
  held(chain.targets[1], 1, 2).set(0, -1, 0);
  chain.settle();
  step(chain, () => -LEN / 2);
  // The base is (0,0,LEN), and the end must lie on y=-LEN/2 at distance LEN:
  // the deterministic horizontal direction is +X, of magnitude sqrt(3)*LEN/2.
  const end = held(ends(chain)[1], 1, 2);
  expect(end.toArray()).toEqual([expect.closeTo(Math.sqrt(3) * LEN / 2, 12), -LEN / 2, LEN]);
  expect(held(chain.dirs[1], 1, 2).length()).toBeCloseTo(1, 12);
  expect(chain.touching).toEqual([false, true]);
});

test("contact that collapses a free article onto its base is refused before publishing a zero direction", () => {
  const chain = straight(2, tuned(40, 0, 0, 0, 0));
  // A supplied wood projection that places the end at its preceding endpoint violates the
  // positive-length constraint. Exercise the actual contact boundary, without repairing it.
  expect(() => moveChain(chain, new THREE.Vector3(), new THREE.Quaternion(), H, () => LEN, () => 0,
    OPEN, () => -Infinity, NONE, () => false, p => { p.set(0, 0, LEN); return true; }))
    .toThrow("FEELER_ARTICLE_COLLAPSED: article 1");
});

describe("an end put where the ground and a rock leave room (rest)", () => {
  // a stepped dome a unit across, centred at the origin on ground at 0: its middle half stands 0.375
  // high, its outer half 0.1875, each a ring of the envelope from the middle out (rockTopAt)
  const rock: Obstacle = { kind: "rock", x: 0, z: 0, y: 0, r: 1, env: Float32Array.from([0.375, 0.375, 0.1875, 0.1875]) };
  const floor: Floor = (x, z) => (Math.hypot(x, z) < 1 ? (Math.hypot(x, z) < 0.5 ? 0.375 : 0.1875) : 0);
  const gap = 0.015625;
  const rested = (x: number, y: number, z: number): { readonly p: number[]; readonly moved: boolean } => {
    const p = new THREE.Vector3(x, y, z), moved = rest(p, gap, floor, [rock]);
    return { p: p.toArray(), moved };
  };

  test("is left where it is when it is clear, even exactly its gap above the ground", () => {
    expect(rested(1.5, 0.3, 0)).toStrictEqual({ p: [1.5, 0.3, 0], moved: false });
    expect(rested(1.5, gap, 0)).toStrictEqual({ p: [1.5, gap, 0], moved: false });
  });

  test("is lifted onto the ground, or onto a rock's top it lies no more than LIFT_MAX under", () => {
    expect(rested(1.5, -0.2, 0.3)).toStrictEqual({ p: [1.5, gap, 0.3], moved: true });
    // 0.375 + gap - 0.36 = 0.03 under the top: lifted onto it
    expect(rested(0.3, 0.36, 0)).toStrictEqual({ p: [0.3, 0.375 + gap, 0], moved: true });
  });

  test("is pushed straight out from the centre to the rock's side at its height, then onto what it stands over there", () => {
    // in the outer ring, 0.0981 under its top: no ring's top lies within LIFT_MAX of it, so out to the footprint's edge
    const out = rested(0.36, 0.1, 0.48);
    expect(out.moved).toBe(true);
    expect(held(out.p[0], 0, out.p.length)).toBeCloseTo(0.6 * (1 + gap), 12);
    expect(held(out.p[2], 2, out.p.length)).toBeCloseTo(0.8 * (1 + gap), 12);
    expect(held(out.p[1], 1, out.p.length)).toBe(0.1);
    // in the middle, 0.2 under the high top but within LIFT_MAX of the low one: it stops against the
    // high step, at the low ring's inner edge (half the radius), and rests on the low ring there
    expect(rested(0.3, 0.17, 0)).toStrictEqual({ p: [0.5 + gap, 0.1875 + gap, 0], moved: true });
    // at the very centre it goes out along +x
    const centre = rested(0, 0.1, 0);
    expect(centre.p).toStrictEqual([1 + gap, 0.1, 0]);
  });

  test("goes no further than a rock's top less LIFT_MAX: just that deep it is lifted, any deeper pushed out", () => {
    // a low flat rock, 1/32 high, so the deepest an end is lifted rather than pushed, its top plus the
    // gap less LIFT_MAX, is a double the top plus the gap less it gives back exactly
    const low: Obstacle = { kind: "rock", x: 0, z: 0, y: 0, r: 1, env: new Float32Array(4).fill(0.03125) };
    const onLow: Floor = (x, z) => (Math.hypot(x, z) < 1 ? 0.03125 : 0);
    const y = 0.03125 + gap - LIFT_MAX;
    expect(0.03125 + gap - y).toBe(LIFT_MAX);
    const at0 = new THREE.Vector3(0.2, y, 0), deeper = new THREE.Vector3(0.2, y - 1e-9, 0);
    expect(rest(at0, gap, onLow, [low])).toBe(true);
    expect(at0.toArray()).toStrictEqual([0.2, 0.03125 + gap, 0]);
    // deeper, no ring's top lies within LIFT_MAX of it, so it goes out to the footprint's edge
    expect(rest(deeper, gap, onLow, [low])).toBe(true);
    expect(deeper.x).toBe(1 + gap);
  });
});

describe("a chain laid from its socket toward where its ends lie (lay)", () => {
  /** What lay left: each end, each direction, and which articles touched. */
  interface Laid { readonly ys: number[][]; readonly dirs: number[][]; readonly touching: boolean[] }
  /** Lay two articles LEN long from the origin toward ends a and b, over floor, with clear. */
  const laid = (a: THREE.Vector3, b: THREE.Vector3, floor: Floor, clear: Clear = () => false): Laid => {
    const ys = [a, b], dirs = [new THREE.Vector3(), new THREE.Vector3()], touching = [false, false];
    lay(ys, new THREE.Vector3(), dirs, () => LEN, () => 0, floor, () => false, NONE, clear, touching, () => false);
    return { ys: ys.map(y => y.toArray()), dirs: dirs.map(d => d.toArray()), touching };
  };

  test("points each article from the end before it at its own and lays its end its length along", () => {
    // the first toward (0, 0, 0.3): along +z, its end at (0, 0, 0.1); the second from there toward
    // (0, 0.4, 0.3), the way (0, 0.4, 0.2) points, (0, 2, 1) / sqrt 5
    const r = laid(new THREE.Vector3(0, 0, 0.3), new THREE.Vector3(0, 0.4, 0.3), OPEN);
    expect(held(r.dirs[0], 0, r.dirs.length)).toStrictEqual([0, 0, 1]);
    expect(held(r.dirs[1], 1, r.dirs.length)[0]).toBe(0);
    const dir = held(r.dirs[1], 1, r.dirs.length);
    expect(held(dir[1], 1, dir.length)).toBeCloseTo(2 / Math.sqrt(5), 15);
    expect(held(dir[2], 2, dir.length)).toBeCloseTo(1 / Math.sqrt(5), 15);
    expect(held(r.ys[1], 1, r.ys.length)[1]).toBeCloseTo(0.2 / Math.sqrt(5), 15);
    const point = held(r.ys[1], 1, r.ys.length);
    expect(held(point[2], 2, point.length)).toBeCloseTo(0.1 + 0.1 / Math.sqrt(5), 15);
    expect(r.touching).toStrictEqual([false, false]);
  });

  test("puts every end but the first where the floor leaves room, and marks it touching", () => {
    // over a floor 0.05 high both ends lie under it: the first, held by its socket, is left, the
    // second lifted to (0, 0.05, 0.3), so the second article points the way (0, 0.05, 0.2) does
    const r = laid(new THREE.Vector3(0, 0, 0.3), new THREE.Vector3(0, 0, 0.3), () => 0.05);
    expect(held(r.dirs[0], 0, r.dirs.length)).toStrictEqual([0, 0, 1]);
    const dir = held(r.dirs[1], 1, r.dirs.length);
    expect(held(dir[1], 1, dir.length)).toBeCloseTo(0.05 / Math.hypot(0.05, 0.2), 15);
    expect(r.touching).toStrictEqual([false, true]);
  });

  test("lays an article its length along the way clear turned it, and marks it touching", () => {
    const up: Clear = (_base, dir, k) => { if (k === 1) dir.set(0, 1, 0); return k === 1; };
    const r = laid(new THREE.Vector3(0, 0, 0.3), new THREE.Vector3(0, 0, 0.5), OPEN, up);
    expect(held(r.dirs[1], 1, r.dirs.length)).toStrictEqual([0, 1, 0]);
    expect(held(r.ys[1], 1, r.ys.length)).toStrictEqual([0, LEN, 0.1]);
    expect(r.touching).toStrictEqual([false, true]);
  });

  test("turns the first article clear as well, and lays the next from the end it turned to", () => {
    // the first turned straight up, its end at (0, LEN, 0); the second from there toward (0, 0, 0.5),
    // the way (0, -0.1, 0.5) points
    const up: Clear = (_base, dir, k) => { if (k === 0) dir.set(0, 1, 0); return k === 0; };
    const r = laid(new THREE.Vector3(0, 0, 0.3), new THREE.Vector3(0, 0, 0.5), OPEN, up);
    expect(held(r.dirs[0], 0, r.dirs.length)).toStrictEqual([0, 1, 0]);
    const dir = held(r.dirs[1], 1, r.dirs.length);
    expect(held(dir[1], 1, dir.length)).toBeCloseTo(-0.1 / Math.hypot(0.1, 0.5), 15);
    expect(held(dir[2], 2, dir.length)).toBeCloseTo(0.5 / Math.hypot(0.1, 0.5), 15);
    expect(r.touching).toStrictEqual([true, false]);
  });

  test("refuses an end that lies on the end before it, which leaves the article no direction", () => {
    expect(() => laid(new THREE.Vector3(0, 0, 0.3), new THREE.Vector3(0, 0, 0.1), OPEN)).toThrow("FEELER_ARTICLE_COLLAPSED");
  });
});
