/**
 * The low stones the centipede climbs: their top surfaces rasterised from triangles, sampled
 * between cells, placed in a field, found, moved with the wrapping world and taken out again. The
 * stone here is a flat square plateau, whose every height is known without running the code.
 */
import { describe, expect, test } from "vitest";
import { rasterTop, sample } from "../src/grid.js";
import { StoneField, stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

const NONE = -1e9;
const SIDE = 0.2, TOP = 0.15;
/** A square plateau SIDE in half-width at height TOP: two triangles. */
const plateau = new Float32Array([
  -SIDE, TOP, -SIDE, SIDE, TOP, -SIDE, SIDE, TOP, SIDE,
  -SIDE, TOP, -SIDE, SIDE, TOP, SIDE, -SIDE, TOP, SIDE,
]);
const R = SIDE * Math.SQRT2;
const shape = stoneShape(plateau, R, TOP);

describe("rasterTop and sample", () => {
  test("a plateau rasterises to its height inside and nothing outside", () => {
    // a 10 x 10 grid of 0.1 cells from -0.5: centres at -0.45 .. 0.45
    const g = rasterTop(plateau, -0.5, -0.5, 10, 0.1);
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) {
      const x = -0.45 + i * 0.1, z = -0.45 + j * 0.1;
      const inside = Math.abs(x) < SIDE && Math.abs(z) < SIDE;
      expect(g[j * 10 + i]).toBeCloseTo(inside ? TOP : NONE, 6);
    }
  });

  test("a triangle seen edge-on from above covers nothing", () => {
    const wall = new Float32Array([0, 0, -0.3, 0, 0.5, 0, 0, 0, 0.3]);
    expect(rasterTop(wall, -0.5, -0.5, 10, 0.1).every(v => v === NONE)).toBe(true);
  });

  test("sample blends four corners bilinearly, takes the highest where one is empty, and is empty off the grid", () => {
    // corners 1, 2 / 3, 4 at cell centres 0.5 and 1.5 of a unit grid from 0
    const g = new Float32Array([1, 2, 3, 4]);
    expect(sample(g, 0, 0, 2, 1, 1, 1)).toBeCloseTo(2.5, 12);
    expect(sample(g, 0, 0, 2, 1, 0.75, 0.5)).toBeCloseTo(1.25, 12);
    expect(sample(new Float32Array([1, NONE, 3, 4]), 0, 0, 2, 1, 1, 1)).toBe(4);
    expect(sample(g, 0, 0, 2, 1, 0.2, 1)).toBe(NONE);
    expect(sample(g, 0, 0, 2, 1, 1, 1.6)).toBe(NONE);
  });
});

describe("a stone shape's grids", () => {
  test("cover the footprint and its ramp: sizes worked by hand for the plateau", () => {
    // R = 0.2 * sqrt 2 = 0.28284. The top grid spans the footprint and 0.05 either side, in 0.02 cells:
    // (2R + 0.1) / 0.02 = 33.28, so 34. The body field reaches past R by the belly (0.17), three blur
    // radii (0.36), the ramp's run down from 0.2 over the top (0.35 / 0.85 = 0.41176) and 0.1:
    // half = 1.32461, so (2 * 1.32461) / 0.03 = 88.31 cells, 89.
    expect(shape.nT).toBe(34);
    expect(shape.half).toBeCloseTo(R + 0.17 + 0.36 + 0.35 / 0.85 + 0.1, 12);
    expect(shape.nB).toBe(89);
    expect(shape.peak).toBeCloseTo(TOP, 6);
  });

  test("ramp the body field down to 0.2 under the stone's base by the field's border", () => {
    const n = shape.nB;
    for (let k = 0; k < n; k++) {
      for (const cell of [k, (n - 1) * n + k, k * n, k * n + n - 1]) expect(held(shape.ramped[cell], cell, shape.ramped.length)).toBeLessThan(-0.2 + 0.03);
    }
  });
});

describe("a stone in the field", () => {
  const X = 5, Z = 7, BASE = terrainHeight(X, Z);

  test("is found from every bucket its fields overlap, however it straddles the field's cells", () => {
    // 4-unit buckets: centred just short of a bucket corner, its square spans four buckets
    for (const [x, z] of [[3.9, -0.1], [-4.05, 8.02], [0.3, 3.7]] as const) {
      const field = new StoneField();
      const s = field.add(shape, x, terrainHeight(x, z), z);
      const next = seededRandom(31);
      for (let k = 0; k < 300; k++) {
        const px = x + (next() - 0.5) * 2 * s.half, pz = z + (next() - 0.5) * 2 * s.half;
        // straight from the stone's own grids, with no buckets in the way
        expect(field.body(px, pz)).toBe(Math.max(terrainHeight(px, pz), sample(s.body, s.box, s.boz, s.nB, 0.03, px, pz)));
        const top = sample(s.top, s.tox, s.toz, s.nT, 0.02, px, pz);
        expect(field.stoneTop(px, pz)).toBe(top > NONE ? top : -Infinity);
      }
    }
  });

  test("taken out of a bucket it shares, leaves the other stone there", () => {
    const field = new StoneField();
    const a = field.add(shape, X, BASE, Z), b = field.add(shape, X + 1, BASE, Z);
    field.remove(a);
    expect(field.stoneAt(X + 1, Z)).toBe(b);
    expect(field.stoneAt(X, Z)).toBeNull();
  });

  test("set on a base far above the soil still has empty corners, and a top raised by the base", () => {
    const field = new StoneField();
    const s = field.add(shape, X, 100, Z);
    expect(s.peak).toBeCloseTo(100 + TOP, 4);
    expect(field.stoneTop(X, Z)).toBeCloseTo(100 + TOP, 4);
    expect(field.stoneAt(X + R, Z + R)).toBeNull();
    expect(field.stoneTop(X + R, Z + R)).toBe(-Infinity);
  });

  test("set on bases that are not single floats, peaks at exactly the highest its top grid holds", () => {
    // the top grid holds single floats, so a peak worked in doubles stands above every point it
    // holds by up to half a single float's step, and a bound taken from it is not one
    const field = new StoneField(), rng = seededRandom(3);
    for (let n = 0; n < 50; n++) {
      const s = field.add(shape, 0, 0.0413 + rng() * 0.2, 0);
      expect(s.peak).toBe(Math.max(...s.top));
      field.remove(s);
    }
  });

  test("buried far under the soil, carries the body on the soil sampled at each body cell's centre, blurred twice", () => {
    const field = new StoneField();
    const s = field.add(shape, X, -5, Z);
    const n = s.nB, br = 4;  // the blur's 0.12 in 0.03 cells
    const soil = Array.from({ length: n * n }, (_, k) => terrainHeight(s.box + (k % n + 0.5) * 0.03, s.boz + (Math.floor(k / n) + 0.5) * 0.03));
    // one box mean of half-width br along rows then columns, by brute force, applied twice
    const once = (h: readonly number[]): number[] => {
      const along = (v: (k: number) => number, i: number): number => {
        let sum = 0, cnt = 0;
        for (let k = Math.max(0, i - br); k <= Math.min(n - 1, i + br); k++) { sum += v(k); cnt++; }
        return sum / cnt;
      };
      const rows = Array.from({ length: n * n }, (_, k) => along(ii => held(h[Math.floor(k / n) * n + ii], Math.floor(k / n) * n + ii, h.length), k % n));
      return Array.from({ length: n * n }, (_, k) => along(jj => held(rows[jj * n + k % n], jj * n + k % n, rows.length), Math.floor(k / n)));
    };
    const want = once(once(soil));
    for (let k = 0; k < n * n; k += 7) expect(held(s.body[k], k, s.body.length)).toBeCloseTo(held(want[k], k, want.length), 5);
  });

  test("is stood on at its top, and the soil elsewhere", () => {
    const field = new StoneField();
    field.add(shape, X, BASE, Z);
    expect(field.stoneTop(X, Z)).toBeCloseTo(BASE + TOP, 6);
    expect(field.surface(X, Z)).toBeCloseTo(BASE + TOP, 6);
    expect(field.stoneTop(X + 3, Z)).toBe(-Infinity);
    expect(field.surface(X + 3, Z)).toBe(terrainHeight(X + 3, Z));
  });

  test("is found under its top only, not in the empty corners of its footprint's square", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    expect(field.stoneAt(X, Z)).toBe(s);
    expect(field.stoneAt(X + 0.1, Z - 0.1)).toBe(s);
    expect(field.stoneAt(X + R, Z + R)).toBeNull();
    expect(field.stoneAt(X + 1, Z)).toBeNull();
    expect(field.stoneAt(X + 40, Z)).toBeNull();
  });

  test("carries the body never lower than what a foot stands on, at generated points over and round it", () => {
    const field = new StoneField();
    field.add(shape, X, BASE, Z);
    const next = seededRandom(3);
    for (let k = 0; k < 400; k++) {
      const x = X + (next() - 0.5) * 2 * shape.half, z = Z + (next() - 0.5) * 2 * shape.half;
      expect(field.body(x, z)).toBeGreaterThanOrEqual(field.surface(x, z) - 1e-6);
    }
    expect(field.body(X + 40, Z)).toBe(terrainHeight(X + 40, Z));
  });

  test("moves with the world when it wraps, and is found at its new place only", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    field.shift(-2000, 2000);
    expect(field.stoneAt(X - 2000, Z + 2000)).toBe(s);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(field.stoneTop(X - 2000, Z + 2000)).toBeCloseTo(BASE + TOP, 6);
  });

  test("is gone once removed, and cannot be removed twice", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    field.remove(s);
    expect(field.stones).toStrictEqual([]);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(() => field.remove(s)).toThrow(`STONE_NOT_IN_FIELD: no stone at (${X}, ${Z}) is in this field`);
  });

  test("a stone of another field is refused, even where this field has one of its own", () => {
    const field = new StoneField(), other = new StoneField();
    const mine = field.add(shape, X, BASE, Z);
    const theirs = other.add(shape, X, BASE, Z);
    expect(() => field.remove(theirs)).toThrow(/^STONE_NOT_IN_FIELD: /);
    expect(field.stones).toStrictEqual([mine]);
    expect(field.stoneAt(X, Z)).toBe(mine);
  });
});

describe("the highest stone about a point (peakNear)", () => {
  // the top grid's cells are 0.02 (TOP_RES); sample answers from the first cell's centre, half a
  // cell in from the grid's corner, to short of the last's, so a stone counts from tox + 0.01 to
  // short of tox + (nT - 0.5) 0.02 along x, and the same along z
  test("is the peak of a stone whose top grid answers some point of the square, from its first cell's centre to short of its last's", () => {
    const field = new StoneField(), s = field.add(shape, 5, 0.3, 7);
    const xLo = s.tox + 0.01, xHi = s.tox + (s.nT - 0.5) * 0.02, zLo = s.toz + 0.01, zHi = s.toz + (s.nT - 0.5) * 0.02;
    expect(field.peakNear(xLo, 7, 0)).toBe(s.peak);
    expect(field.peakNear(xLo - 1e-9, 7, 0)).toBe(-Infinity);
    expect(field.peakNear(xHi - 1e-9, 7, 0)).toBe(s.peak);
    expect(field.peakNear(xHi, 7, 0)).toBe(-Infinity);
    expect(field.peakNear(5, zLo, 0)).toBe(s.peak);
    expect(field.peakNear(5, zLo - 1e-9, 0)).toBe(-Infinity);
    expect(field.peakNear(5, zHi - 1e-9, 0)).toBe(s.peak);
    expect(field.peakNear(5, zHi, 0)).toBe(-Infinity);
    // a square reaching it from either side on either axis counts it, one falling short does not
    expect(field.peakNear(xLo - 0.2, 7, 0.25)).toBe(s.peak);
    expect(field.peakNear(xLo - 0.3, 7, 0.25)).toBe(-Infinity);
    expect(field.peakNear(xHi + 0.2, 7, 0.25)).toBe(s.peak);
    expect(field.peakNear(xHi + 0.3, 7, 0.25)).toBe(-Infinity);
    expect(field.peakNear(5, zLo - 0.2, 0.25)).toBe(s.peak);
    expect(field.peakNear(5, zLo - 0.3, 0.25)).toBe(-Infinity);
    expect(field.peakNear(5, zHi + 0.2, 0.25)).toBe(s.peak);
    expect(field.peakNear(5, zHi + 0.3, 0.25)).toBe(-Infinity);
  });

  test("finds a stone in the next cell of the field the square reaches into, either way on either axis, and takes the higher of two", () => {
    // the field's cells are 4 across: stones whose grids start past 4 and end short of 0 lie in cells
    // the square about (3.9, -0.1) only reaches into across a cell's edge
    const field = new StoneField(), east = field.add(shape, 4.4, 0.1, -0.1), south = field.add(shape, 3.9, 0.2, -0.5);
    const north = field.add(shape, 3.9, 0.15, 4.4), west = field.add(shape, -0.4, 0.05, -0.1);
    expect(east.tox).toBeGreaterThan(4);
    expect(north.toz).toBeGreaterThan(4);
    expect(west.tox + west.nT * 0.02).toBeLessThan(0);
    expect(south.toz + south.nT * 0.02).toBeLessThan(0);
    expect(field.peakNear(3.9, -0.1, 0.25)).toBe(Math.max(east.peak, south.peak));
    expect(field.peakNear(3.9, 4.1, 0.25)).toBe(north.peak);
    expect(field.peakNear(0.1, -0.1, 0.25)).toBe(west.peak);
    expect(new StoneField().peakNear(3.9, -0.1, 0.25)).toBe(-Infinity);
  });

  test("over any field, on either side of the origin, is the highest peak of every stone whose top grid the square meets, found without the field's cells", () => {
    const rng = seededRandom(23);
    let found = 0, asked = 0;
    for (let f = 0; f < 12; f++) {
      const field = new StoneField();
      for (let k = 0; k < 30; k++) field.add(shape, 24 * rng() - 12, 0.3 * rng(), 24 * rng() - 12);
      // the first cell's centre to short of the last's on each axis, as the test above works it
      const meets = (lo: number, nT: number, c: number, r: number): boolean => c + r >= lo + 0.01 && c - r < lo + (nT - 0.5) * 0.02;
      for (let q = 0; q < 150; q++) {
        const x = 26 * rng() - 13, z = 26 * rng() - 13, r = 2 * rng();
        const reached = field.stones.filter(s => meets(s.tox, s.nT, x, r) && meets(s.toz, s.nT, z, r));
        const want = reached.reduce((h, s) => Math.max(h, s.peak), -Infinity);
        expect(field.peakNear(x, z, r)).toBe(want);
        asked++;
        if (reached.length > 0) found++;
      }
    }
    // a good share of the squares reach a stone, so the answer is not -Infinity throughout
    expect(found).toBeGreaterThan(asked / 10);
  });
});
