/**
 * The low stones the centipede climbs: their top surfaces rasterised from triangles, sampled
 * between cells, placed in a field, found, moved with the wrapping world and taken out again. The
 * stone here is a flat square plateau, whose every height is known without running the code.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { rasterTop, sample, spline } from "../src/grid.js";
import { BODY_FIELD_SLOPE, StoneField, stoneShape } from "../src/stones.js";
import { TERRAIN_BEND, TERRAIN_SLOPE, terrainHeight } from "../src/terrain.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { R, SIDE, TOP, plateau } from "./cast-fixtures.js";
import { SOIL_BEND, SOIL_SLOPE } from "./terrain-hand.js";

const NONE = -1e9;
const shape = stoneShape(plateau, R);
/**
 * The body field's steepest slope: the soil's, plus a bilinear blend of cells that differ from
 * their neighbours by at most (0.85 + SOIL_SLOPE) of a cell (a ramp falling at 0.85 over soil rising
 * at SOIL_SLOPE, blurred, which averages and so keeps that bound), whose gradient is at most sqrt 2
 * times it: 1.5456.
 */
const FIELD_SLOPE = SOIL_SLOPE + Math.SQRT2 * (0.85 + SOIL_SLOPE);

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
    // (2R + 0.1) / 0.02 = 33.28, so 34.
    //
    // The body grid (test claim c7cd19bc, upheld on board task 389b1076) reaches until the ramp has
    // come down under the soil, and then two blurs farther. A body cell is raised from the top when its
    // centre lies within half a 0.03 cell's diagonal of the footprint, and the square widening by
    // ceil((0.17 + 0.12) / 0.03) = 10 cells carries that 10 cells' diagonals on: the raised cells lie
    // within R + 10.5 * 0.03 * sqrt 2 = 0.72832 of the centre. At d from it the ramp, falling at 0.85
    // from the plateau's 0.15, is at most 0.15 - 0.85 (d - 0.72832); lifted by half the soil's bend
    // (0.1255846, terrain.ts's amplitudes times their squared wavevectors) times the spread of the
    // blurred, sampled cells, 2 (2 (9^2 - 1) / 12 + 1/4) 0.03^2 = 0.02445, so by 0.0015353, it is
    // under soil rising from the base at the soil's slope, 0.142304, once
    // d >= (0.15 + 0.85 * 0.72832 + 0.0015353) / (0.85 - 0.142304) = 1.088896. Two blurs of 4 cells
    // carry a cell 8 cells on, and the outer centres are half a cell in: half = 1.088896 + 8.5 * 0.03
    // = 1.343896, and 2 * 1.343896 / 0.03 = 89.59 cells, 90.
    expect(SOIL_BEND).toBeCloseTo(0.1255846, 6);
    const lift = 0.5 * SOIL_BEND * 2 * (2 * (80 / 12) + 0.25) * 0.03 ** 2;
    expect(lift).toBeCloseTo(0.0015353, 6);
    // the plateau's corners are held in float32, its top as 0.15 rounded so
    const raised = R + 10.5 * 0.03 * Math.SQRT2, clear = (Math.fround(TOP) + 0.85 * raised + lift) / (0.85 - SOIL_SLOPE);
    expect(shape.nT).toBe(34);
    expect(shape.half).toBeCloseTo(clear + 8.5 * 0.03, 12);
    expect(shape.half).toBeCloseTo(1.343896, 5);
    expect(shape.nB).toBe(90);
    expect(shape.peak).toBeCloseTo(TOP, 6);
  });

  test("ramp the body field down to 0.2 under the stone's base by the field's border", () => {
    const n = shape.nB;
    for (let k = 0; k < n; k++) {
      for (const cell of [k, (n - 1) * n + k, k * n, k * n + n - 1]) expect(held(shape.ramped[cell], cell, shape.ramped.length)).toBeLessThan(-0.2 + 0.03);
    }
  });

  test("ramp it down no faster than the drape slope between any two neighbours, to within a double's rounding", () => {
    // 0.85 of a 0.03 cell along a row or column, of its diagonal across one: held in doubles, as the
    // body field's slope bound takes it
    const n = shape.nB;
    let pairs = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const h = held(shape.ramped[j * n + i], j * n + i, shape.ramped.length);
      if (i + 1 < n) { expect(Math.abs(h - held(shape.ramped[j * n + i + 1], j * n + i + 1, shape.ramped.length))).toBeLessThanOrEqual(0.85 * 0.03 + 1e-15); pairs++; }
      if (j + 1 < n) { expect(Math.abs(h - held(shape.ramped[(j + 1) * n + i], (j + 1) * n + i, shape.ramped.length))).toBeLessThanOrEqual(0.85 * 0.03 + 1e-15); pairs++; }
      if (i + 1 < n && j + 1 < n) { expect(Math.abs(h - held(shape.ramped[(j + 1) * n + i + 1], (j + 1) * n + i + 1, shape.ramped.length))).toBeLessThanOrEqual(0.85 * 0.03 * Math.SQRT2 + 1e-15); pairs++; }
    }
    expect(pairs).toBe(3 * n * n - 4 * n + 1);
  });
});

describe("the bounds the body field is built on", () => {
  test("are the soil's slope and bend and the field's slope, each worked by hand", () => {
    expect(TERRAIN_SLOPE).toBeCloseTo(SOIL_SLOPE, 15);
    expect(TERRAIN_BEND).toBeCloseTo(SOIL_BEND, 15);
    expect(BODY_FIELD_SLOPE).toBeCloseTo(FIELD_SLOPE, 15);
    expect(BODY_FIELD_SLOPE).toBeCloseTo(1.545634, 6);
  });
});

describe("the body field over stones set as the game sets them", () => {
  test("is continuous across every edge of each stone's body grid, and nowhere steeper than its bound", () => {
    // 200 stones over the world, each on its own field, on the base chunks.ts gives one: the least of
    // the soil at its centre and at 8 points round its rim
    expect(SOIL_SLOPE).toBeCloseTo(0.142304, 6);
    const next = seededRandom(11);
    let edges = 0, pairs = 0;
    for (let n = 0; n < 200; n++) {
      const x = (next() - 0.5) * 2000, z = (next() - 0.5) * 2000, field = new StoneField();
      let base = terrainHeight(x, z);
      for (let a = 0; a < 8; a++) base = Math.min(base, terrainHeight(x + R * Math.cos(a * Math.PI / 4), z + R * Math.sin(a * Math.PI / 4)));
      const s = field.add(shape, x, base, z);
      // the stone adds nothing at its grid's outer cells: none at all before the blur, and after it
      // only what its running window sums leave in rounding, far under a millionth of a millionth
      for (let c = 0; c < s.nB; c++) {
        for (const cell of [c, (s.nB - 1) * s.nB + c, c * s.nB, c * s.nB + s.nB - 1]) expect(Math.abs(held(s.body[cell], cell, s.body.length))).toBeLessThan(1e-14);
      }
      // the grid's samples run from its first cell centre to its last: either side of each, 1e-7 apart
      const first = 0.015, last = (s.nB - 0.5) * 0.03, e = 1e-7;
      for (let k = 0; k <= 50; k++) {
        const t = first + (k / 50) * (last - first);
        for (const [ax, az, bx, bz] of [
          [s.box + first - e, s.boz + t, s.box + first + e, s.boz + t], [s.box + last - e, s.boz + t, s.box + last + e, s.boz + t],
          [s.box + t, s.boz + first - e, s.box + t, s.boz + first + e], [s.box + t, s.boz + last - e, s.box + t, s.boz + last + e],
        ] as const) {
          edges++;
          // held in doubles, the field keeps its bound to within their rounding
          expect(Math.abs(field.body(ax, az) - field.body(bx, bz)), JSON.stringify({ n, ax, az })).toBeLessThanOrEqual(FIELD_SLOPE * 2 * e + 1e-12);
        }
      }
      // and pairs up to 0.05 apart anywhere over the grid and past it
      for (let k = 0; k < 100; k++) {
        const px = s.box - 0.1 + next() * (2 * s.half + 0.2), pz = s.boz - 0.1 + next() * (2 * s.half + 0.2);
        const qx = px + (next() - 0.5) * 0.1, qz = pz + (next() - 0.5) * 0.1;
        pairs++;
        expect(Math.abs(field.body(px, pz) - field.body(qx, qz))).toBeLessThanOrEqual(FIELD_SLOPE * Math.hypot(px - qx, pz - qz) + 1e-12);
        // and the body is never under what a foot stands on, here as in the case below
        expect(field.body(px, pz)).toBeGreaterThanOrEqual(field.surface(px, pz) - 1e-6);
      }
    }
    expect([edges, pairs]).toStrictEqual([200 * 51 * 4, 200 * 100]);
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
        // (test claim f302e6b4, upheld on board task 389b1076: the grid holds how far the stone stands
        // over the soil, so the body is the soil plus it, and nothing off the grid's square)
        expect(field.body(px, pz)).toBe(terrainHeight(px, pz) + Math.max(0, spline(s.body, s.box, s.boz, s.nB, 0.03, px, pz, { y: 0, sx: 0, sz: 0 }).y));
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

  test("set on a base under the soil still has empty corners, and a top raised by the base", () => {
    // test claim a89acf59, upheld on board task 389b1076: a base over the soil is refused (below), so
    // the raised top is checked half a unit under it
    const field = new StoneField();
    const s = field.add(shape, X, BASE - 0.5, Z);
    expect(s.peak).toBeCloseTo(BASE - 0.5 + TOP, 6);
    expect(field.stoneTop(X, Z)).toBeCloseTo(BASE - 0.5 + TOP, 6);
    expect(field.stoneAt(X + R, Z + R)).toBeNull();
    expect(field.stoneTop(X + R, Z + R)).toBe(-Infinity);
  });

  test("set on bases that are not single floats, peaks at exactly the highest its top grid holds", () => {
    // the top grid holds single floats, so a peak worked in doubles stands above every point it
    // holds by up to half a single float's step, and a bound taken from it is not one
    const field = new StoneField(), rng = seededRandom(3);
    for (let n = 0; n < 50; n++) {
      // under the soil at the centre, as chunks.ts sets every stone's base (test claim 044944a5)
      const base = terrainHeight(0, 0) - rng() * 0.2;
      expect(Math.fround(base)).not.toBe(base);
      const s = field.add(shape, 0, base, 0);
      expect(s.peak).toBe(Math.max(...s.top));
      field.remove(s);
    }
  });

  // one box mean of half-width 4 cells (the blur's 0.12 in 0.03 cells) along rows then columns, by
  // brute force, of an n x n grid
  const once = (h: readonly number[], n: number): number[] => {
    const along = (v: (k: number) => number, i: number): number => {
      let sum = 0, cnt = 0;
      for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i + 4); k++) { sum += v(k); cnt++; }
      return sum / cnt;
    };
    const rows = Array.from({ length: n * n }, (_, k) => along(ii => held(h[Math.floor(k / n) * n + ii], Math.floor(k / n) * n + ii, h.length), k % n));
    return Array.from({ length: n * n }, (_, k) => along(jj => held(rows[jj * n + k % n], jj * n + k % n, rows.length), Math.floor(k / n)));
  };

  test("buried far under the soil, adds nothing to it: the body rides the soil itself, across the grid's edges too, wherever it is buried", () => {
    // test claim f37e6675, upheld on board task 389b1076: a buried stone stands nowhere over the soil
    const next = seededRandom(41);
    let examined = 0;
    for (let n = 0; n < 20; n++) {
      const x = (next() - 0.5) * 2000, z = (next() - 0.5) * 2000, field = new StoneField();
      const s = field.add(shape, x, terrainHeight(x, z) - 1 - next() * 5, z);
      expect(s.body.every(v => v === 0)).toBe(true);
      for (let k = 0; k < 100; k++) {
        const px = s.box - 0.1 + next() * (2 * s.half + 0.2), pz = s.boz - 0.1 + next() * (2 * s.half + 0.2);
        expect(field.body(px, pz)).toBe(terrainHeight(px, pz));
        examined++;
      }
    }
    expect(examined).toBe(2000);
  });

  test("set on the soil, carries the body on how far its ramp, lifted, stands over the soil at each body cell's centre, blurred twice", () => {
    // the lift worked by hand in the sizes case above: half the soil's bend times the cells' spread
    const field = new StoneField(), s = field.add(shape, X, BASE, Z), n = s.nB;
    const lift = 0.5 * SOIL_BEND * 2 * (2 * (80 / 12) + 0.25) * 0.03 ** 2;
    const over = Array.from({ length: n * n }, (_, c) =>
      Math.max(0, held(shape.ramped[c], c, shape.ramped.length) + BASE + lift - terrainHeight(s.box + (c % n + 0.5) * 0.03, s.boz + (Math.floor(c / n) + 0.5) * 0.03)));
    const want = once(once(over, n), n);
    expect(want.some(v => v > 0.1)).toBe(true);
    for (let c = 0; c < n * n; c += 7) expect(held(s.body[c], c, s.body.length)).toBeCloseTo(held(want[c], c, want.length), 12);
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

  test("put into the bucket read just before, taken out of it or moved within it, shows at the next read", () => {
    // the field keeps the bucket it read last, and every read here is of bucket (1, 1), 4 units a
    // side from (4, 4): what changes in it between two reads must show in the second
    const field = new StoneField();
    expect(field.stoneAt(X, Z)).toBeNull();
    const s = field.add(shape, X, BASE, Z);
    expect(field.stoneAt(X, Z)).toBe(s);
    expect(field.stoneTop(X, Z)).toBeCloseTo(BASE + TOP, 6);
    field.remove(s);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(field.stoneTop(X, Z)).toBe(-Infinity);
    // a second stone, then the world moved a unit along x: it stands at X + 1 and no longer at X
    const again = field.add(shape, X, BASE, Z);
    expect(field.stoneAt(X, Z)).toBe(again);
    field.shift(1, 0);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(field.stoneAt(X + 1, Z)).toBe(again);
  });

  test("is gone once removed, and cannot be removed twice", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    field.remove(s);
    expect(field.stones).toStrictEqual([]);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(() => field.remove(s)).toThrow(`STONE_NOT_IN_FIELD: no stone at (${X}, ${Z}) is in this field`);
  });

  test("on a base above the soil at its centre is refused by name: its body field could not come down to the soil by its grid's edge", () => {
    const field = new StoneField();
    expect(() => field.add(shape, X, BASE + 0.001, Z))
      .toThrow(`STONE_BASE_ABOVE_SOIL: a stone at (${String(X)}, ${String(Z)}) on a base at ${String(BASE + 0.001)}, above the soil's ${String(BASE)} there`);
    expect(field.stones).toStrictEqual([]);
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
    // on the soil at its centre, as chunks.ts sets a base no higher (test claim 962d0af0)
    const field = new StoneField(), s = field.add(shape, 5, terrainHeight(5, 7), 7);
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
    // each base under the soil at its centre, as chunks.ts sets them, by its own depth (test claim ba6786ff)
    const sunk = (x: number, depth: number, z: number): number => terrainHeight(x, z) - depth;
    const field = new StoneField(), east = field.add(shape, 4.4, sunk(4.4, 0.2, -0.1), -0.1), south = field.add(shape, 3.9, sunk(3.9, 0.1, -0.5), -0.5);
    const north = field.add(shape, 3.9, sunk(3.9, 0.15, 4.4), 4.4), west = field.add(shape, -0.4, sunk(-0.4, 0.25, -0.1), -0.1);
    // the two the square about (3.9, -0.1) meets differ, so the higher of them is a choice
    expect(east.peak).not.toBe(south.peak);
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
      // centres over [-12, 12] on each axis, each base under the soil there, as chunks.ts sets them (test claim 2e4f1b27)
      for (let k = 0; k < 30; k++) {
        const x = 24 * rng() - 12, depth = 0.3 * rng(), z = 24 * rng() - 12;
        field.add(shape, x, terrainHeight(x, z) - depth, z);
      }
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

describe("segment clearance over stones and soil (clears)", () => {
  test("rejects segments dipping below soil or a stone top and accepts those above the peak or beside it", () => {
    const field = new StoneField();
    const X = 5, Z = -3, BASE = terrainHeight(X, Z);
    const s = field.add(shape, X, BASE, Z);
    const gap = 0.05;
    const horiz = new THREE.Vector3(1, 0, 0);
    // Below soil: rejected by terrainClears.
    expect(field.clears(new THREE.Vector3(X + 10, terrainHeight(X + 10, Z) - 0.1, Z), horiz, 0.5, gap)).toBe(false);
    // Above the stone's peak + gap: skipped via peak fast path and accepted.
    expect(field.clears(new THREE.Vector3(X - 0.5, s.peak + gap + 0.02, Z), horiz, 1.0, gap)).toBe(true);
    // Crossing through the stone below its top: rejected by gridClearsTube.
    expect(field.clears(new THREE.Vector3(X - 0.5, s.peak - 0.05, Z), horiz, 1.0, gap)).toBe(false);
    // Passing beside the stone in the same bucket, above soil + gap but below s.peak + gap: accepted.
    const besideZ = Z + shape.half + 0.5;
    const soilBeside = terrainHeight(X, besideZ);
    expect(field.clears(new THREE.Vector3(X - 0.2, soilBeside + gap + 0.05, besideZ), horiz, 0.4, gap)).toBe(true);
    // Multi-bucket segment spanning bucket edge x = 4 into x = 5: rejected through stone, accepted above.
    expect(field.clears(new THREE.Vector3(3.5, s.peak - 0.05, Z), horiz, 2.0, gap)).toBe(false);
    // Deeply sunk stone (over grid identically zero) and maxPeak maintenance on remove.
    const buried = field.add(shape, X + 8, terrainHeight(X + 8, Z) - 2.0, Z);
    expect(buried.body.every(v => v === 0)).toBe(true);
    // Removing the highest-peak stone recomputes maxPeak from remaining stones; removing a lower stone keeps maxPeak.
    const low = field.add(shape, X + 16, terrainHeight(X + 16, Z) - 0.5, Z);
    field.remove(s);
    const lowClearY = Math.max(low.peak, terrainHeight(X + 16, Z)) + gap + 0.05;
    expect(field.clears(new THREE.Vector3(X + 15.5, lowClearY, Z), horiz, 1.0, gap)).toBe(true);
    field.remove(buried);
    field.remove(low);
    // Elevated ray casts with dy >= 0 and dy < 0 staying above maxPeak skip stone checks cleanly.
    const hit = { t: Infinity, nx: 0, ny: 0, nz: 0, stone: null };
    expect(field.castTop(new THREE.Ray(new THREE.Vector3(X, 2, Z), new THREE.Vector3(1, 0, 0)), 10, hit).t).toBe(Infinity);
    expect(field.castTop(new THREE.Ray(new THREE.Vector3(X, 2, Z), new THREE.Vector3(0, -1, 0)), 1, hit).t).toBe(Infinity);
  });
});
