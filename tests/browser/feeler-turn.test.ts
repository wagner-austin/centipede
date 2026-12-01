/**
 * How an article is turned clear of what it would pass into, against docs/plans/body-antennae.md
 * ("Clearance"): the article from p along d for len stands gap clear where it is at least gap above
 * the ground continuously, including its base and end, and clear of every rock's enlarged
 * envelope along its whole length (plan-clearance.ts).
 * Not clear, it is turned by an angle that clears it: up about the horizontal across it, found by 16
 * halvings of the turn from none to straight up, where straight up clears, and, where the ground
 * alone would not stop it (only a rock or a stem is in the way), sideways either way about the
 * vertical, found the same way over a quarter turn, where a full quarter turn clears. The smallest
 * of those is taken, up first on a tie; where none clears, as from a base that is itself buried, it
 * is refused. Over generated bases and directions on the game's own ground beside a low rock, a tall
 * one and a grass stem, src/feelers.ts's turnClear turns every article exactly as the plan's
 * procedure, written here, does, and every outcome occurs: left alone, turned up, round either way,
 * and refused.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { turnClear } from "../../src/feelers.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { StoneField } from "../../src/stones.js";
import { seededRandom } from "../../src/world/random.js";
import { makeGame } from "./page.js";
import { SAMPLES, clears } from "./plan-clearance.js";

const HALVINGS = 16;

function floorAt(ground: StoneField, rocks: readonly Obstacle[], x: number, z: number): number {
  return Math.max(ground.surface(x, z), ...rocks.map(r => rockTopAt(r, x, z)));
}


const toward = (h: number, e: number): THREE.Vector3 => new THREE.Vector3(Math.sin(h) * Math.cos(e), Math.sin(e), Math.cos(h) * Math.cos(e));

/** The least turn up to most, by HALVINGS halvings, that clears: the upper end of the last bracket. */
function least(ok: (a: number) => boolean, most: number): number {
  let lo = 0, hi = most;
  for (let k = 0; k < HALVINGS; k++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return hi;
}

/** What the plan's procedure does to an article: whether and how it turns it, by how much, and where it ends pointing. */
/** Refused where no turn clears, its angle then Infinity and its direction as it was. */
interface Outcome { readonly how: "left" | "up" | "round" | "refused"; readonly a: number; readonly dir: THREE.Vector3 }

function planned(ground: StoneField, rocks: readonly Obstacle[], p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): Outcome {
  const ok = (dir: THREE.Vector3): boolean => clears(ground, rocks, p, dir, len, gap);
  if (ok(d)) return { how: "left", a: 0, dir: d.clone() };
  const heading = Math.atan2(d.x, d.z), elev = Math.atan2(d.y, Math.hypot(d.x, d.z));
  let best: Outcome = { a: Infinity, dir: d.clone(), how: "refused" };
  // turned up only where straight up clears, as from any base that does
  if (ok(toward(heading, Math.PI / 2))) {
    const up = least(a => ok(toward(heading, elev + a)), Math.PI / 2 - elev);
    best = { a: up, dir: toward(heading, elev + up), how: "up" };
  }
  if (clears(ground, [], p, d, len, gap)) {
    for (const sign of [1, -1]) {
      const turn = (a: number): THREE.Vector3 => toward(heading + sign * a, elev);
      if (!ok(turn(Math.PI / 2))) continue;
      const a = least(x => ok(turn(x)), Math.PI / 2);
      if (a < best.a) best = { a, dir: turn(a), how: "round" };
    }
  }
  return best;
}

test("an article lying exactly gap above a flat rock top is clear, as the plan's 'at least' says, and one a hair lower is not", () => {
  const g = makeGame(), ground = g.world.ground.stones;
  const x = g.bug.headPose.x + 1.5, z = g.bug.headPose.z, base = ground.surface(x, z);
  // a broad rock whose top is flat, half a unit over the ground there, under the whole article
  const rocks: Obstacle[] = [{ kind: "rock", x, z, y: base, r: 1, env: new Float32Array(8).fill(0.5) }];
  const d = new THREE.Vector3(1, 0, 0), len = 0.13, gap = 0.0175, top = floorAt(ground, rocks, x, z);
  for (let s = 1; s <= SAMPLES; s++) expect(floorAt(ground, rocks, x + (s / SAMPLES) * len, z)).toBe(top);
  const level = new THREE.Vector3(x, top + gap, z), got = d.clone();
  expect(turnClear(ground, rocks, level, got, len, gap)).toBe(false);
  expect(got).toEqual(d);
  // a hair lower the base itself is not clear, so no direction is: it is refused, never turned
  const lower = new THREE.Vector3(x, top + gap - 1e-9, z);
  expect(() => turnClear(ground, rocks, lower, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
});

test("from a base a hair short of its gap over bare soil, an article is refused whichever way it points, upright or level", () => {
  // Codex's case on board task efb1203f: (1, 1) on soil with no stone, the base 0.001 and then 1e-9
  // short of gap above it, so the base itself is not clear and no article from it can be
  const ground = new StoneField(), len = 0.13, gap = 0.0175;
  for (const short of [0.001, 1e-9]) {
    const p = new THREE.Vector3(1, ground.surface(1, 1) + gap - short, 1);
    for (const d of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)]) {
      const got = d.clone();
      expect(() => turnClear(ground, [], p, got, len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
      // refused, it is left as it was
      expect(got.toArray()).toStrictEqual(d.toArray());
    }
  }
  // exactly gap above, the upright one is clear as it is
  const level = new THREE.Vector3(1, ground.surface(1, 1) + gap, 1), up = new THREE.Vector3(0, 1, 0);
  expect(turnClear(ground, [], level, up, len, gap)).toBe(false);
});

test("an article that turning up and turning round clear by the same least angle is turned up, as the plan says of a tie", () => {
  // Claim936c48ea: level and tangent to the gap-expanded rim, its end1e-7 inside and1e-9 too low.
  // turn of either kind, a 2^16th of a quarter turn, lifts it clear or swings its end out of the rock
  const g = makeGame(), ground = g.world.ground.stones;
  const cx = g.bug.headPose.x + 1.5, cz = g.bug.headPose.z, base = ground.surface(cx, cz), r = 0.3, len = 0.13, gap = 0.0175;
  const rocks: Obstacle[] = [{ kind: "rock", x: cx, z: cz, y: base, r, env: new Float32Array(8).fill(0.4) }];
  const end = new THREE.Vector3(cx + r + gap - 1e-7, 0, cz), top = floorAt(ground, rocks, cx, cz);
  const p = new THREE.Vector3(end.x, top + gap - 1e-9, end.z - len), d = new THREE.Vector3(0, 0, 1);
  const want = planned(ground, rocks, p, d, len, gap);
  const step = Math.PI / 2 / 2 ** HALVINGS;
  expect(clears(ground, rocks, p, d, len, gap)).toBe(false);
  // up and round outward each clear at the least angle, so the two tie
  expect(clears(ground, rocks, p, toward(0, step), len, gap)).toBe(true);
  expect(clears(ground, rocks, p, toward(step, 0), len, gap)).toBe(true);
  expect(clears(ground, [], p, d, len, gap)).toBe(true);
  expect(want.how).toBe("up");
  expect(want.a).toBe(step);
  const got = d.clone();
  expect(turnClear(ground, rocks, p, got, len, gap)).toBe(true);
  expect([got.x, got.y, got.z]).toEqual([want.dir.x, want.dir.y, want.dir.z]);
  expect(got.y).toBeGreaterThan(0);
});

test("every article is turned clear exactly as the plan's procedure turns it, and every outcome occurs", () => {
  const g = makeGame(), ground = g.world.ground.stones, rng = seededRandom(7);
  const cx = g.bug.headPose.x + 0.8, cz = g.bug.headPose.z + 0.8, base = ground.surface(cx, cz);
  const rocks: Obstacle[] = [
    { kind: "rock", x: cx, z: cz, y: base, r: 0.3, env: new Float32Array(8).fill(0.12) },
    { kind: "rock", x: cx + 0.7, z: cz, y: base, r: 0.12, env: new Float32Array(8).fill(0.9) },
    { kind: "stem", x: cx - 0.5, z: cz + 0.2, y: base, r: 0.01, env: new Float32Array(8).fill(0.6) },
  ];
  const seen = { left: 0, up: 0, round: 0, refused: 0 };
  for (let i = 0; i < 3000; i++) {
    const rock = rocks[i % 3] ?? rocks[0];
    if (rock === undefined) throw new Error("NO_ROCK");
    const ang = rng() * 2 * Math.PI, dist = rock.r * (0.6 + rng() * 1.4) + 0.02;
    const p = new THREE.Vector3(rock.x + dist * Math.sin(ang), 0, rock.z + dist * Math.cos(ang));
    // mostly just clear of the floor there; now and then sunk into it, or short of its gap over it
    // by up to 2 mm, over the soil or a rock's top
    const sunk = rng(), gap = 0.0175;
    p.y = floorAt(ground, rocks, p.x, p.z) + (sunk < 0.04 ? -0.03 : sunk < 0.08 ? gap - 0.002 * rng() - 1e-9 : 0.018 + rng() * 0.08);
    // aimed roughly at the rock, low or level
    const at = Math.atan2(rock.x - p.x, rock.z - p.z) + (rng() - 0.5) * 1.6;
    const d = toward(at, -0.6 + rng() * 0.8), len = 0.13 * (0.6 + rng() * 0.4);
    const want = planned(ground, rocks, p, d, len, gap), got = d.clone();
    seen[want.how]++;
    // a base short of its gap is refused, whichever way the article pointed
    if (sunk < 0.08) expect(want.how).toBe("refused");
    if (want.how === "refused") {
      expect(() => turnClear(ground, rocks, p, got, len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
      continue;
    }
    const turned = turnClear(ground, rocks, p, got, len, gap);
    expect(turned).toBe(want.how !== "left");
    expect([got.x, got.y, got.z]).toEqual([want.dir.x, want.dir.y, want.dir.z]);
    expect(got.length()).toBeCloseTo(1, 12);
    // independent of the procedure: every turned article clears, and a turn up meets clearance
    // within one halving of its range: turned by that much less, it does not clear
    expect(clears(ground, rocks, p, got, len, gap)).toBe(true);
    if (want.how === "up") {
      const heading = Math.atan2(d.x, d.z), elev = Math.atan2(d.y, Math.hypot(d.x, d.z)), step = (Math.PI / 2 - elev) / 2 ** HALVINGS;
      expect(clears(ground, rocks, p, toward(heading, Math.atan2(got.y, Math.hypot(got.x, got.z)) - 1.5 * step), len, gap)).toBe(false);
    }
  }
  for (const how of ["left", "up", "round", "refused"] as const) expect(seen[how]).toBeGreaterThan(20);
});
