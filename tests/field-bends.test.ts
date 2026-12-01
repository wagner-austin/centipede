/**
 * The bounds the nearest search reads a field's curve from (board task 389b1076; field-nearest.ts),
 * against the curve itself: a spline's slope turns along no line faster than splineBends' rise over
 * the 3 x 3 cells round the point's nearest centre, nor down faster than its fall, read off its second
 * difference along generated lines; a max pyramid answers at least the most of any range, that most
 * itself for one cell, and 0 off the grid; and a stone field's parts curve within riseWithin and
 * fallWithin round any point, the soil within TERRAIN_BEND.
 */
import { describe, expect, test } from "vitest";
import { maxPyramid, pyramidMax, spline, splineBends } from "../src/grid.js";
import { Ground } from "../src/ground.js";
import { stoneShape } from "../src/stones.js";
import { TERRAIN_BEND, terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { R, plateau } from "./cast-fixtures.js";

/** The second difference of f along the line through (x, z) the way (c, s), step e: f's second derivative there, where it is constant across the step. */
const bend = (f: (x: number, z: number) => number, x: number, z: number, c: number, s: number, e: number): number =>
  (f(x + c * e, z + s * e) - 2 * f(x, z) + f(x - c * e, z - s * e)) / (e * e);

describe("a spline's bends", () => {
  test("bound how fast its slope turns, up and down, along any line near each centre", () => {
    const next = seededRandom(91), n = 12;
    let lines = 0;
    for (const res of [1, 0.5]) for (let m = 0; m < 10; m++) {
      const grid = Float64Array.from({ length: n * n }, () => next() * 2 - 0.5), { rise, fall } = splineBends(grid, n, res);
      const y = (x: number, z: number): number => spline(grid, 0, 0, n, res, x, z, { y: 0, sx: 0, sz: 0 }).y;
      const most = (b: Float64Array, i: number, j: number): number => {
        let v = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const a = i + di, c = j + dj;
          if (a >= 0 && c >= 0 && a < n && c < n) v = Math.max(v, held(b[c * n + a], c * n + a, b.length));
        }
        return v;
      };
      for (let k = 0; k < 400; k++) {
        // a point inside the square, a step off its edge, its nearest centre the rounding of its offset
        const x = (0.01 + next() * (n - 0.02)) * res, z = (0.01 + next() * (n - 0.02)) * res, a = next() * 2 * Math.PI;
        const i = Math.round(x / res - 0.5), j = Math.round(z / res - 0.5), f = bend(y, x, z, Math.cos(a), Math.sin(a), 1e-3 * res);
        expect(f).toBeLessThanOrEqual(most(rise, i, j) + 1e-6 / (res * res));
        expect(-f).toBeLessThanOrEqual(most(fall, i, j) + 1e-6 / (res * res));
        lines++;
      }
    }
    expect(lines).toBe(8000);
  });

  test("are those of a bowl: a field rising as the square of the distance curves up at twice its rate, and down nowhere", () => {
    // v = i^2 + j^2: every second difference along an axis 2, every mixed one 0, past the grid's edge
    // where the cells count 0 aside
    const n = 8, grid = Float64Array.from({ length: n * n }, (_, k) => (k % n) ** 2 + Math.floor(k / n) ** 2), { rise, fall } = splineBends(grid, n, 0.5);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      expect(held(rise[j * n + i], j * n + i, rise.length)).toBe(2 / 0.25);
      // the inner cells' own differences are 2, and their mixed differences 0
      expect(held(fall[j * n + i], j * n + i, fall.length)).toBe(0);
    }
  });
});

describe("a max pyramid", () => {
  test("answers at least the most of any range of its grid, that most for one cell, and 0 off it", () => {
    const next = seededRandom(92);
    let ranges = 0;
    for (const n of [1, 2, 5, 16, 23]) {
      const grid = Float64Array.from({ length: n * n }, () => next()), levels = maxPyramid(grid, n);
      // one cell per level, the last a single one
      expect(held(levels[levels.length - 1], levels.length - 1, levels.length).length).toBe(1);
      const top = held(levels[levels.length - 1], levels.length - 1, levels.length);
      expect(held(top[0], 0, top.length)).toBe(Math.max(...grid));
      for (let k = 0; k < 200; k++) {
        const i0 = Math.floor(next() * (n + 4)) - 2, j0 = Math.floor(next() * (n + 4)) - 2, i1 = i0 + Math.floor(next() * n), j1 = j0 + Math.floor(next() * n);
        let most = 0;
        for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) most = Math.max(most, held(grid[j * n + i], j * n + i, grid.length));
        expect(pyramidMax(levels, n, i0, j0, i1, j1)).toBeGreaterThanOrEqual(most);
        ranges++;
      }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) expect(pyramidMax(levels, n, i, j, i, j)).toBe(held(grid[j * n + i], j * n + i, grid.length));
      expect([pyramidMax(levels, n, n, 0, n + 3, n), pyramidMax(levels, n, -3, -3, -1, n), pyramidMax(levels, n, 2, 2, 1, 3)]).toStrictEqual([0, 0, 0]);
    }
    expect(ranges).toBe(1000);
  });
});

describe("a stone field's parts", () => {
  test("curve, up and down, no faster than riseWithin and fallWithin bound round any point, the soil no faster than TERRAIN_BEND", () => {
    const ground = new Ground(new TreeLayout([])), shape = stoneShape(plateau, R), next = seededRandom(93), field = ground.stones;
    for (let s = 0; s < 3; s++) {
      const x = 40 + (next() - 0.5) * 0.6, z = -30 + (next() - 0.5) * 0.6;
      field.add(shape, x, terrainHeight(x, z) - next() * 0.1, z);
    }
    let lines = 0;
    for (let k = 0; k < 300; k++) {
      const cx = 40 + (next() - 0.5) * 2, cz = -30 + (next() - 0.5) * 2, r = next() * 0.3;
      for (const stone of [null, ...field.within(cx, cz, r, [])]) {
        const rise = field.riseWithin(stone, cx, cz, r), fall = field.fallWithin(stone, cx, cz, r);
        if (stone === null) expect([rise, fall]).toStrictEqual([TERRAIN_BEND, TERRAIN_BEND]);
        const y = (x: number, z: number): number => field.partAt(stone, x, z, { y: 0, sx: 0, sz: 0 }).y;
        for (let p = 0; p < 4; p++) {
          // a point within r of the centre, its step kept within r too
          const d = next() * Math.max(0, r - 2e-4), b = next() * 2 * Math.PI, a = next() * 2 * Math.PI;
          const f = bend(y, cx + d * Math.cos(b), cz + d * Math.sin(b), Math.cos(a), Math.sin(a), 1e-4);
          expect(f).toBeLessThanOrEqual(rise + 1e-4);
          expect(-f).toBeLessThanOrEqual(fall + 1e-4);
          lines++;
        }
      }
    }
    expect(lines).toBeGreaterThan(1500);
  });
});
