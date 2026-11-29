/**
 * makeNoise3 (src/util.ts) against Ken Perlin's Java reference implementation of improved noise,
 * ported line for line from https://mrl.cs.nyu.edu/~perlin/noise/ (read 2026-11-29) below, over the
 * permutation the docstring states. Every hash, offset and corner the game's noise reads is held to
 * the reference's at points spread over many unit cubes, negative and far from the origin included.
 */
import { describe, expect, test } from "vitest";
import { held, makeNoise3 } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** The permutation makeNoise3's docstring states: 0 to 255, Fisher-Yates from the top on seededRandom(seed). */
function permutation(seed: number): number[] {
  const rng = seededRandom(seed), out = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1)), t = held(out[i], i, out.length);
    out[i] = held(out[j], j, out.length);
    out[j] = t;
  }
  return out;
}

/** Perlin's ImprovedNoise.noise, its p[] the permutation twice over as his static block fills it. */
function reference(perm: readonly number[]): (x: number, y: number, z: number) => number {
  const P = [...perm, ...perm], p = (k: number): number => held(P[k], k, P.length);
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (t: number, a: number, b: number): number => a + t * (b - a);
  const grad = (hash: number, x: number, y: number, z: number): number => {
    const h = hash & 15, u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  };
  return (x, y, z) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p(X) + Y, AA = p(A) + Z, AB = p(A + 1) + Z, B = p(X + 1) + Y, BA = p(B) + Z, BB = p(B + 1) + Z;
    return lerp(w, lerp(v, lerp(u, grad(p(AA), x, y, z), grad(p(BA), x - 1, y, z)),
      lerp(u, grad(p(AB), x, y - 1, z), grad(p(BB), x - 1, y - 1, z))),
    lerp(v, lerp(u, grad(p(AA + 1), x, y, z - 1), grad(p(BA + 1), x - 1, y, z - 1)),
      lerp(u, grad(p(AB + 1), x, y - 1, z - 1), grad(p(BB + 1), x - 1, y - 1, z - 1))));
  };
}

describe("makeNoise3", () => {
  test.each([1, 7, 1234])("is Perlin's improved noise over its seed's permutation, seed %i", seed => {
    const noise = makeNoise3(seed), want = reference(permutation(seed)), rng = seededRandom(seed + 100);
    for (let k = 0; k < 2000; k++) {
      // a quarter of the points far out (hundreds of cubes, past the table's 256 wrap), the rest near
      const span = k % 4 === 0 ? 2000 : 12, x = (rng() - 0.5) * span, y = (rng() - 0.5) * span, z = (rng() - 0.5) * span;
      expect(noise(x, y, z)).toBeCloseTo(want(x, y, z), 12);
    }
  });

  test("is zero at every lattice point and stays within [-1, 1]", () => {
    const noise = makeNoise3(5), rng = seededRandom(6);
    for (let k = 0; k < 500; k++) {
      const lattice = (): number => Math.floor((rng() - 0.5) * 600);
      // + 0 reads a -0 as 0
      expect(noise(lattice(), lattice(), lattice()) + 0).toBe(0);
      const v = noise((rng() - 0.5) * 40, (rng() - 0.5) * 40, (rng() - 0.5) * 40);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
    }
  });
});
