/**
 * The stone grids against references written another way. Each grid function is run over generated
 * inputs, placed off the origin, and compared cell by cell with a brute-force version of what its
 * docstring says: a cell centre's height is the highest triangle over it (found by edge signs and the
 * triangle's plane, not barycentrics); a max filter or box mean is the max or mean of the window, clipped
 * at the edges; the slope limit is the highest h(q) less the slope times the 8-neighbour chamfer distance
 * (its closed form); and bilinear sampling reproduces a linear field exactly.
 */
import { describe, expect, test } from "vitest";
import { blur, dilate, rasterTop, sample, slopeLimit } from "../src/grid.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

const NONE = -1e9;

/** A grid of n x n values drawn from `next` in [-1, 1), every `empty`-th cell left NONE. */
function grid(next: () => number, n: number, empty = 0): Float32Array {
  return Float32Array.from({ length: n * n }, (_, k) => (empty > 0 && k % empty === 0 ? NONE : next() * 2 - 1));
}

/** The highest of the triangles over (px, pz), by edge signs and each plane, or NONE; null when (px, pz) lies on an edge. */
function highestOver(tris: Float32Array, px: number, pz: number): number | null {
  let best = NONE;
  for (let t = 0; t < tris.length; t += 9) {
    const v = (k: number): number => held(tris[t + k], t + k, tris.length);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [v(0), v(1), v(2), v(3), v(4), v(5), v(6), v(7), v(8)];
    const edge = (x0: number, z0: number, x1: number, z1: number): number => (x1 - x0) * (pz - z0) - (z1 - z0) * (px - x0);
    const e = [edge(ax, az, bx, bz), edge(bx, bz, cx, cz), edge(cx, cz, ax, az)];
    // too near an edge to say which side the code's tolerance puts it
    if (e.some(s => Math.abs(s) < 1e-4)) return null;
    if (!(e.every(s => s > 0) || e.every(s => s < 0))) continue;
    // the plane through the three vertices: normal (b - a) x (c - a), y where it is level with the point
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    best = Math.max(best, ay - (nx * (px - ax) + nz * (pz - az)) / ny);
  }
  return best;
}

describe("rasterTop", () => {
  test("every cell centre gets the highest triangle over it, or nothing, for generated triangles partly off the grid", () => {
    const next = seededRandom(21);
    let covered = 0, empty = 0;
    for (let c = 0; c < 60; c++) {
      const ox = (next() - 0.5) * 6, oz = (next() - 0.5) * 6, n = 8 + Math.floor(next() * 12), res = 0.05 + next() * 0.15;
      // triangles round the grid's middle, reaching past its sides
      const mid = (o: number): number => o + n * res * (next() * 1.6 - 0.3);
      const tris = Float32Array.from({ length: 9 * (1 + Math.floor(next() * 3)) }, (_, k) => (k % 3 === 1 ? next() : k % 3 === 0 ? mid(ox) : mid(oz)));
      const got = rasterTop(tris, ox, oz, n, res);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const want = highestOver(tris, ox + (i + 0.5) * res, oz + (j + 0.5) * res);
        if (want === null) continue;
        if (want === NONE) { expect(held(got[j * n + i], j * n + i, got.length)).toBe(NONE); empty++; } else { expect(held(got[j * n + i], j * n + i, got.length)).toBeCloseTo(want, 4); covered++; }
      }
    }
    expect(covered).toBeGreaterThan(500);
    expect(empty).toBeGreaterThan(500);
  });
});

describe("rasterTop at its tolerances", () => {
  // the right triangle (0,0), (1,0), (0,1) at height 0.25, its vertices taken in the order that makes
  // the weight under test the one of (0,0), the corner facing the long edge; a 2e-6 grid puts a cell
  // centre just past that edge, 1e-6 out in that weight exactly (each placement found by search)
  const right = (order: readonly (readonly [number, number])[]): Float32Array => Float32Array.from(order.flatMap(([x, z]) => [x, 0.25, z]));
  const cases = [
    ["l1", right([[0, 0], [1, 0], [0, 1]]), 0, 0.999999, 1e-6, 0.999999],
    ["l2", right([[1, 0], [0, 0], [0, 1]]), 0, 0.999999, 1e-6, 0.999999],
    ["l3", right([[1, 0], [0, 1], [0, 0]]), 0.999999, 0, 0.999999, 1e-6],
  ] as const;

  test.each(cases)("a centre exactly a millionth outside in %s still counts, and two millionths out does not", (_, tris, ox, oz, farOx, farOz) => {
    // one cell, so the grid's only height
    expect(rasterTop(tris, ox, oz, 1, 2e-6)[0]).toBeCloseTo(0.25, 6);
    expect(rasterTop(tris, farOx, farOz, 1, 2e-6)[0]).toBe(NONE);
  });

  // the same right triangle in its own order, and a centre half a millionth past each side of its box:
  // within the millionth of the triangle's weights, so only the box keeps it out
  const box = [
    ["least x", -5e-7, 0.25], ["greatest x", 1 + 5e-7, 2.5e-7], ["least z", 0.25, -5e-7], ["greatest z", 2.5e-7, 1 + 5e-7],
  ] as const;

  test.each(box)("a centre past the triangle's %s is not covered, though within its weights' millionth", (_, x, z) => {
    // the weights of (x, z) in (0,0), (1,0), (0,1), worked from the triangle: 1 - x - z, x and z
    expect(Math.min(1 - x - z, x, z)).toBeGreaterThan(-1e-6);
    const tris = right([[0, 0], [1, 0], [0, 1]]);
    // one cell of 2e-6 whose centre is (x, z)
    expect(rasterTop(tris, x - 1e-6, z - 1e-6, 1, 2e-6)[0]).toBe(NONE);
  });

  test("a sliver standing nearly on edge covers the centres along its footprint at its own height", () => {
    // from (0, 0) to (1, 0), its third corner 2^-40 off that line: every centre on z = 0 from x = 0 to
    // x = 0.75 lies on it, and the rows beside it are bare
    const sliver = new Float32Array([1, 0.5, 0, 0.5, 0.5, 2 ** -40, 0, 0.5, 0]);
    const got = rasterTop(sliver, -0.125, -0.125, 4, 0.25);
    expect(Array.from(got)).toStrictEqual([0.5, 0.5, 0.5, 0.5, ...Array.from({ length: 12 }, () => NONE)]);
  });

  test("a triangle exactly edge-on from above covers nothing, even lying right along a row of centres", () => {
    // upright over the line z = 0 from x = 0 to x = 0.75, through the centres of the first row: it has no
    // footprint, and each centre's weights would be 0 / 0
    const upright = new Float32Array([0, 0, 0, 0.75, 0, 0, 0.375, 1, 0]);
    expect(Array.from(rasterTop(upright, -0.125, -0.125, 4, 0.25))).toStrictEqual(Array.from({ length: 16 }, () => NONE));
  });
});

describe("dilate", () => {
  test("each cell is the highest of the square of half-width r round it, clipped at the edges", () => {
    const next = seededRandom(22);
    for (let c = 0; c < 30; c++) {
      const n = 3 + Math.floor(next() * 10), r = Math.floor(next() * 4), src = grid(next, n, c % 3 === 0 ? 4 : 0);
      const got = dilate(src, n, r);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        let m = NONE;
        for (let jj = Math.max(0, j - r); jj <= Math.min(n - 1, j + r); jj++) for (let ii = Math.max(0, i - r); ii <= Math.min(n - 1, i + r); ii++) {
          const k = jj * n + ii;
          m = Math.max(m, held(src[k], k, src.length));
        }
        expect(held(got[j * n + i], j * n + i, got.length)).toBe(m);
      }
    }
  });
});

describe("slopeLimit", () => {
  test("each cell rises to the highest of h(q) less the slope times the 8-neighbour chamfer distance to q", () => {
    const next = seededRandom(23);
    for (let c = 0; c < 20; c++) {
      const n = 4 + Math.floor(next() * 9), res = 0.02 + next() * 0.1, slope = 0.3 + next() * 1.5;
      // a few peaks on empty ground, so the ramps reach across the grid
      const src = Float32Array.from({ length: n * n }, () => (next() < 0.15 ? next() * 2 : NONE));
      const want = Array.from({ length: n * n }, (_, k) => {
        const i = k % n, j = Math.floor(k / n);
        let m = NONE;
        for (let q = 0; q < n * n; q++) {
          const di = Math.abs(q % n - i), dj = Math.abs(Math.floor(q / n) - j), lo = Math.min(di, dj), hi = Math.max(di, dj);
          m = Math.max(m, held(src[q], q, src.length) - slope * res * (hi - lo + Math.SQRT2 * lo));
        }
        return m;
      });
      const got = slopeLimit(Float32Array.from(src), n, res, slope);
      for (let k = 0; k < n * n; k++) expect(held(got[k], k, got.length)).toBeCloseTo(held(want[k], k, want.length), 4);
    }
  });
});

describe("blur", () => {
  test("is the mean of each row's window, then of each column's, clipped at the edges", () => {
    const next = seededRandom(24);
    for (let c = 0; c < 30; c++) {
      const n = 2 + Math.floor(next() * 10), r = Math.floor(next() * 5), src = grid(next, n);
      const mean = (lo: number, hi: number, value: (k: number) => number): number => {
        let s = 0;
        for (let k = lo; k <= hi; k++) s += value(k);
        return s / (hi - lo + 1);
      };
      const lo = (i: number): number => Math.max(0, i - r), hi = (i: number): number => Math.min(n - 1, i + r);
      const rows = Array.from({ length: n * n }, (_, k) => mean(lo(k % n), hi(k % n), ii => held(src[Math.floor(k / n) * n + ii], Math.floor(k / n) * n + ii, src.length)));
      const got = blur(src, n, r);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        expect(held(got[j * n + i], j * n + i, got.length)).toBeCloseTo(mean(lo(j), hi(j), jj => held(rows[jj * n + i], jj * n + i, rows.length)), 5);
      }
    }
  });
});

describe("sample", () => {
  // a grid off the origin holding the linear field 10 fz + fx, fx and fz counted in cells from the
  // first centre: bilinear blending reproduces a linear field exactly, wherever it is asked
  const n = 5, ox = 2, oz = -1, res = 0.5;
  const linear = Float32Array.from({ length: n * n }, (_, k) => 10 * Math.floor(k / n) + (k % n));
  const point = (fx: number, fz: number): [number, number] => [ox + (fx + 0.5) * res, oz + (fz + 0.5) * res];

  test("reproduces the linear field between centres, and is empty from the last centre on and before the first", () => {
    const next = seededRandom(25);
    let inside = 0;
    for (let k = 0; k < 400; k++) {
      const fx = next() * (n + 1) - 1, fz = next() * (n + 1) - 1;
      const [x, z] = point(fx, fz);
      if (fx >= 0 && fz >= 0 && fx < n - 1 && fz < n - 1) { expect(sample(linear, ox, oz, n, res, x, z)).toBeCloseTo(10 * fz + fx, 4); inside++; }
      else expect(sample(linear, ox, oz, n, res, x, z)).toBe(NONE);
    }
    expect(inside).toBeGreaterThan(150);
  });

  test("with any one corner empty, takes the highest of the others", () => {
    // in the cell from centre (1, 2): corners 21, 22 / 31, 32, the point a quarter and a half across
    const [x, z] = point(1.25, 2.5);
    for (const [corner, k] of [2 * n + 1, 2 * n + 2, 3 * n + 1, 3 * n + 2].entries()) {
      const g = Float32Array.from(linear);
      g[k] = NONE;
      expect(sample(g, ox, oz, n, res, x, z)).toBe(corner === 3 ? 31 : 32);
    }
  });
});
