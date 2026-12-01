/**
 * rockClears, worked by hand on one rock: centred on the origin, 1 across its footprint's radius,
 * standing on y = 0, its envelope four rings of tops 0.5, 0.375, 0.25 and 0.125 from the middle out
 * (ring i spans radii i / 4 to (i + 1) / 4), and a gap of 1/64, every value a binary fraction so the
 * equalities below are exact. A stretch is clear where every point of it stands its gap above the top
 * of the ring under it; one that only touches a ring's edge is judged as over that ring. Then any
 * rock, anywhere and of any size, against the same judgement worked by its points (planClears).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { rockClears, rockTopAt, type Obstacle } from "../src/rocks.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

const ROCK: Obstacle = { kind: "rock", x: 0, z: 0, y: 0, r: 1, env: new Float32Array([0.5, 0.375, 0.25, 0.125]) };
const GAP = 1 / 64;

/** Whether the stretch from a to b clears the rock. */
function clears(a: THREE.Vector3, b: THREE.Vector3): boolean {
  const d = b.clone().sub(a);
  return rockClears(ROCK, a, d.clone().normalize(), d.length(), GAP, 0);
}

/** Both ways along the stretch from a to b. */
const bothWays = (a: THREE.Vector3, b: THREE.Vector3): readonly boolean[] => [clears(a, b), clears(b, a)];

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

describe("a stretch over the rock", () => {
  test("passing over the middle is clear 1/64 above the top ring and not below it", () => {
    expect(bothWays(v(-2, 0.53, 0), v(2, 0.53, 0))).toStrictEqual([true, true]);
    expect(bothWays(v(-2, 0.45, 0), v(2, 0.45, 0))).toStrictEqual([false, false]);
  });

  test("missing the rock's footprint is clear however low it is", () => {
    expect(bothWays(v(-2, -1, 1.5), v(2, -1, 1.5))).toStrictEqual([true, true]);
  });

  test("crossing a narrow chord of a higher ring between its 12 sample points is not clear, and just outside that ring is", () => {
    // the line z = 0.7499 dips inside radius 0.75, ring 2 (top 0.25), for |x| < sqrt(0.75^2 - 0.7499^2)
    // = 0.0122; at height 0.25 it is under that ring's 0.265625 and over ring 3's 0.140625. From
    // x = -1.05 to 0.95 its twelfth parts fall at -1.05 + k/6, the nearest -0.05, outside the chord
    const a = v(-1.05, 0.25, 0.7499), b = v(0.95, 0.25, 0.7499);
    for (let k = 1; k <= 12; k++) {
      const q = a.clone().lerp(b, k / 12);
      expect(q.y).toBeGreaterThanOrEqual(rockTopAt(ROCK, q.x, q.z) + GAP);
    }
    expect(bothWays(a, b)).toStrictEqual([false, false]);
    // at z = 0.7501 it stays over ring 3
    expect(bothWays(v(-1.05, 0.25, 0.7501), v(0.95, 0.25, 0.7501))).toStrictEqual([true, true]);
  });

  test("crossing a narrow chord of the outermost ring is judged at the rock's edge", () => {
    // the line z = 0.9999 is over ring 3 (top 0.125, so 0.140625 with the gap) for |x| < 0.0141 only
    expect(bothWays(v(-1.05, 0.13, 0.9999), v(0.95, 0.13, 0.9999))).toStrictEqual([false, false]);
    expect(bothWays(v(-1.05, 0.15, 0.9999), v(0.95, 0.15, 0.9999))).toStrictEqual([true, true]);
  });

  test("sloping across a ring is judged where it crosses into it low, whichever way it runs", () => {
    // the line z = 0.7 is over ring 2 for |x| < c = sqrt(0.75^2 - 0.7^2) = sqrt(0.0725), rising 0.1 per
    // unit of x from 0.26 at x = -c: under 0.265625 only at the low crossing, the first one met going
    // +x and the last going -x; at the rock's edge, x = -sqrt(0.51), it stands 0.2155 over ring 3
    const c = Math.sqrt(0.0725), h = (x: number, lift: number): number => 0.26 + lift + 0.1 * (x + c);
    expect(bothWays(v(-1, h(-1, 0), 0.7), v(1, h(1, 0), 0.7))).toStrictEqual([false, false]);
    expect(bothWays(v(-1, h(-1, 0.01), 0.7), v(1, h(1, 0.01), 0.7))).toStrictEqual([true, true]);
  });

  test("ending low inside the middle ring is not clear, though it crosses into it high enough", () => {
    // from x = 0.4 (ring 1) to x = 0.1 (ring 0), y = 0.51 + 0.1 (x - 0.1): 0.525 where it crosses
    // radius 0.25, over 0.515625, but 0.51 at its end, under it
    const h = (x: number, lift: number): number => 0.51 + lift + 0.1 * (x - 0.1);
    expect(bothWays(v(0.4, h(0.4, 0), 0), v(0.1, h(0.1, 0), 0))).toStrictEqual([false, false]);
    expect(bothWays(v(0.4, h(0.4, 0.01), 0), v(0.1, h(0.1, 0.01), 0))).toStrictEqual([true, true]);
  });

  test("standing upright, exactly its gap above the top, is clear, and the least bit lower is not", () => {
    // at radius 0.125, ring 0: 0.5 + 1/64 = 0.515625
    expect(rockClears(ROCK, v(0.125, 0.515625, 0), v(0, 1, 0), 0.25, GAP, 0)).toBe(true);
    expect(rockClears(ROCK, v(0.125, 0.515625 - 2 ** -20, 0), v(0, 1, 0), 0.25, GAP, 0)).toBe(false);
  });

  test("standing upright on a ring's edge is judged as over the ring inside, as running along or off it is", () => {
    // Codex's review of e68af7b: at radius 0.75, the edge of rings 2 and 3, upright for 0.1 at 0.2,
    // which clears ring 3 (0.140625) but not ring 2 (0.265625)
    expect(rockClears(ROCK, v(0.75, 0.2, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(0.75, 0.2, 0), v(1, 0, 0), 0.1, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(0.75, 0.27, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(true);
  });

  test("standing upright on the centre is judged over the middle ring, and on the footprint's edge over the outermost", () => {
    expect(rockClears(ROCK, v(0, 0.515625, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(true);
    expect(rockClears(ROCK, v(0, 0.515625 - 2 ** -20, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(false);
    // radius 1 exactly: ring 3's 0.140625; any further out, nothing
    expect(rockClears(ROCK, v(1, 0.13, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(1, 0.15, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(true);
    expect(rockClears(ROCK, v(1 + 2 ** -20, -1, 0), v(0, 1, 0), 0.1, GAP, 0)).toBe(true);
  });

  test("starting on a ring's edge and running out of it is judged as over the ring inside", () => {
    // from radius 0.75 out along +x at 0.2: over ring 3 (0.140625) but on ring 2's edge (0.265625)
    expect(rockClears(ROCK, v(0.75, 0.2, 0), v(1, 0, 0), 0.5, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(0.75, 0.27, 0), v(1, 0, 0), 0.5, GAP, 0)).toBe(true);
  });

  test("ending on a ring's edge from outside it is judged as over the ring inside", () => {
    // from radius 1 in along -x for 0.25 at 0.2: over ring 3, ending on ring 2's edge
    expect(rockClears(ROCK, v(1, 0.2, 0), v(-1, 0, 0), 0.25, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(1, 0.27, 0), v(-1, 0, 0), 0.25, GAP, 0)).toBe(true);
  });

  test("level across the middle exactly its gap above the top ring is clear, and the least bit lower is not", () => {
    // over ring 0 from x = -0.25 to 0.25, where the top is 0.5 + 1/64 = 0.515625
    expect(bothWays(v(-2, 0.515625, 0), v(2, 0.515625, 0))).toStrictEqual([true, true]);
    expect(bothWays(v(-2, 0.515625 - 2 ** -20, 0), v(2, 0.515625 - 2 ** -20, 0))).toStrictEqual([false, false]);
  });

  test("only touching a ring's edge, tangent to it, is judged as over that ring", () => {
    // the line z = 0.5 meets radius 0.5, ring 1's edge (top 0.375 + 1/64 = 0.390625), at x = 0 alone:
    // |q + f h|^2 = 0.25 has the one root f = 1 from x = -1, exactly
    expect(bothWays(v(-1, 0.3, 0.5), v(1, 0.3, 0.5))).toStrictEqual([false, false]);
    expect(bothWays(v(-1, 0.4, 0.5), v(1, 0.4, 0.5))).toStrictEqual([true, true]);
  });

  test("of no length, it is judged at its one point", () => {
    expect(rockClears(ROCK, v(0.125, 0.4, 0), v(1, 0, 0), 0, GAP, 0)).toBe(false);
    expect(rockClears(ROCK, v(0.125, 0.52, 0), v(1, 0, 0), 0, GAP, 0)).toBe(true);
    expect(rockClears(ROCK, v(1.5, -1, 0), v(1, 0, 0), 0, GAP, 0)).toBe(true);
  });
});

/**
 * The judgement worked another way, by the points rather than by the discs: the stretch clears where each point of it
 * that can be lowest over a ring stands gap above that ring's top. Those points are its two ends,
 * each judged against the ring it lies over (rockTopAt's ring, an end on an edge against the ring
 * inside), and each crossing of a ring's edge, judged against the ring inside that edge, found from
 * the stretch's nearest approach to the centre and the half chord either side of it.
 */
function planClears(rock: Obstacle, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  const n = rock.env.length, qx = p.x - rock.x, qz = p.z - rock.z, hh = d.x * d.x + d.z * d.z;
  const below = (f: number, k: number): boolean => p.y + d.y * f < rock.y + held(rock.env[k], k, n) + gap;
  for (const f of [0, len]) {
    const s = (Math.hypot(qx + d.x * f, qz + d.z * f) / rock.r) * n;
    if (s <= n && below(f, Math.max(0, Math.ceil(s) - 1))) return false;
  }
  if (hh === 0) return true;
  const fm = -(qx * d.x + qz * d.z) / hh, m2 = (qx + fm * d.x) ** 2 + (qz + fm * d.z) ** 2;
  for (let k = 0; k < n; k++) {
    const R = ((k + 1) / n) * rock.r;
    if (m2 > R * R) continue;
    const w = Math.sqrt((R * R - m2) / hh);
    for (const f of [fm - w, fm + w]) if (f >= 0 && f <= len && below(f, k)) return false;
  }
  return true;
}

describe("any rock and any stretch", () => {
  test("is judged as the plan's ends and crossings judge it, both ways, wherever the rock stands and however large", () => {
    const rng = seededRandom(91);
    let clear = 0, notClear = 0;
    for (let i = 0; i < 3000; i++) {
      const rings = 1 + Math.floor(rng() * 6), env = new Float32Array(rings);
      let top = 0.2 + 0.5 * rng();
      for (let k = 0; k < rings; k++) { env[k] = top; top -= 0.1 * rng(); }
      const rock: Obstacle = { kind: "rock", x: 8 * rng() - 4, z: 8 * rng() - 4, y: 0.2 * rng() - 0.1, r: 0.2 + 1.5 * rng(), env };
      const p = v(rock.x + (2 * rng() - 1) * 2.5 * rock.r, rng() - 0.1, rock.z + (2 * rng() - 1) * 2.5 * rock.r);
      const steep = i % 10 === 0 ? v(0, i % 20 === 0 ? 1 : -1, 0) : v(2 * rng() - 1, (2 * rng() - 1) * (i % 2 === 0 ? 0.1 : 1), 2 * rng() - 1);
      const d = steep.normalize(), len = 3 * rng(), gap = 0.05 * rng();
      const want = planClears(rock, p, d, len, gap);
      expect(rockClears(rock, p, d, len, gap, 0)).toBe(want);
      const end = p.clone().addScaledVector(d, len);
      expect(rockClears(rock, end, d.clone().negate(), len, gap, 0)).toBe(want);
      if (want) clear++; else notClear++;
    }
    // both answers are common, so neither is given everywhere
    expect(Math.min(clear, notClear)).toBeGreaterThan(300);
  });
});
