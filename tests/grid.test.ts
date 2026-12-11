/**
 * The stone grids against references written another way. Each grid function is run over generated
 * inputs, placed off the origin, and compared cell by cell with a brute-force version of what its
 * docstring says: a cell centre's height is the highest triangle over it (found by edge signs and the
 * triangle's plane, not barycentrics); a max filter or box mean is the max or mean of the window, clipped
 * at the edges; the slope limit is the highest h(q) less the slope times the 8-neighbour chamfer distance
 * (its closed form); bilinear sampling reproduces a linear field exactly; and the spline reproduces a
 * linear field exactly, stands a quarter of a square cell over a parabola, and has a slope that is its
 * height's own rate of change, running on where the nearest centre changes.
 */
import { describe, expect, test } from "vitest";
import { blur, dilate, maxPyramid, newGridCell, pyramidMax, rasterTop, sample, slopeLimit, spline, splineBends, type FieldSlope, type GridBounds } from "../src/grid.js";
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
        expect(held(got[j * n + i], j * n + i, got.length)).toBe(mean(lo(j), hi(j), jj => held(rows[jj * n + i], jj * n + i, rows.length)));
      }
    }
  });

  test("handles Float64Array, all-zero grids, sparse isolated columns, and explicit GridBounds bit-for-bit", () => {
    const n = 12, r = 2;
    // All-zero Float64Array returns all zeros.
    const zeros = new Float64Array(n * n);
    expect(Array.from(blur(zeros, n, r))).toStrictEqual(Array.from(zeros));
    // Sparse grid with zero rows, zero columns between non-zero spans, and tight GridBounds.
    const sparse = new Float64Array(n * n);
    sparse[2 * n + 2] = 3.5;
    sparse[2 * n + 9] = 1.25;
    sparse[9 * n + 5] = 2.0;
    const bounds: GridBounds = { minI: 2, maxI: 9, minJ: 2, maxJ: 9 };
    const full = blur(sparse, n, r);
    const bounded = blur(sparse, n, r, bounds);
    expect(Array.from(bounded)).toStrictEqual(Array.from(full));
    // Verify sparse splineBends and maxPyramid on all-zero and bounded sparse grids.
    const zeroBends = splineBends(zeros, n, 0.5);
    expect(Array.from(zeroBends.rise)).toStrictEqual(Array.from(zeros));
    expect(Array.from(zeroBends.fall)).toStrictEqual(Array.from(zeros));
    const boundedBends = splineBends(full, n, 0.5, { minI: 0, maxI: n - 1, minJ: 0, maxJ: n - 1 });
    const fullBends = splineBends(full, n, 0.5);
    expect(Array.from(boundedBends.rise)).toStrictEqual(Array.from(fullBends.rise));
    expect(Array.from(boundedBends.fall)).toStrictEqual(Array.from(fullBends.fall));
    const zeroPyr = maxPyramid(zeros, n);
    expect(pyramidMax(zeroPyr, n, 0, 0, n - 1, n - 1)).toBe(0);
    const fullPyr = maxPyramid(full, n);
    const boundedPyr = maxPyramid(full, n, { minI: 0, maxI: n - 1, minJ: 0, maxJ: n - 1 });
    expect(boundedPyr.map(l => Array.from(l))).toStrictEqual(fullPyr.map(l => Array.from(l)));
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

describe("spline", () => {
  // a grid off the origin, fx and fz counted in cells from the first centre, as sample's above
  const n = 9, ox = 2, oz = -1, res = 0.5;
  const point = (fx: number, fz: number): [number, number] => [ox + (fx + 0.5) * res, oz + (fz + 0.5) * res];
  const filled = (f: (i: number, j: number) => number): Float64Array => Float64Array.from({ length: n * n }, (_, k) => f(k % n, Math.floor(k / n)));
  const read = (g: Float64Array, fx: number, fz: number): FieldSlope => spline(g, ox, oz, n, res, ...point(fx, fz), { y: 0, sx: 0, sz: 0 });
  // points whose three nearest centres either way are all on the grid: a cell and a half in from its edge
  const inner = (next: () => number): [number, number] => [1.5 + next() * (n - 4), 1.5 + next() * (n - 4)];

  test("reproduces a linear field exactly, and its slope, per unit and not per cell", () => {
    // the weights sum to 1 and their mean is the point, so a linear field is read back as it is
    const g = filled((i, j) => 10 * j + i), next = seededRandom(61);
    for (let k = 0; k < 300; k++) {
      const [fx, fz] = inner(next), s = read(g, fx, fz);
      expect([s.y, s.sx, s.sz].map(v => Number(v.toFixed(9)))).toStrictEqual([10 * fz + fx, 1 / res, 10 / res].map(v => Number(v.toFixed(9))));
    }
  });

  test("stands a quarter of a square cell over a parabola, with the parabola's own slope", () => {
    // the weights' spread about the point is a quarter of a square cell along each axis, so over
    // fx^2 + 3 fz^2 the reading is the parabola plus 1/4 + 3/4, and its slope 2 fx and 6 fz per cell
    const g = filled((i, j) => i * i + 3 * j * j), next = seededRandom(62);
    for (let k = 0; k < 300; k++) {
      const [fx, fz] = inner(next), s = read(g, fx, fz);
      expect(s.y).toBeCloseTo(fx * fx + 3 * fz * fz + 1, 9);
      expect(s.sx).toBeCloseTo((2 * fx) / res, 9);
      expect(s.sz).toBeCloseTo((6 * fz) / res, 9);
    }
  });

  test("over generated grids, has for its slope its height's rate of change, and both run on across the lines halfway between centres", () => {
    const next = seededRandom(63);
    let lines = 0;
    for (let m = 0; m < 20; m++) {
      const g = filled(() => next() * 2 - 1);
      for (let k = 0; k < 40; k++) {
        const fx = next() * (n - 1), fz = next() * (n - 1), e = 1e-6, s = read(g, fx, fz);
        // a central difference over 2e-6 cells, which a quadratic per piece takes exactly but for
        // rounding, unless a halfway line falls between its ends
        const across = Math.round(fx - e) !== Math.round(fx + e) || Math.round(fz - e) !== Math.round(fz + e);
        if (!across && fx > e && fz > e && fx < n - 1 - e && fz < n - 1 - e) {
          expect((read(g, fx + e, fz).y - read(g, fx - e, fz).y) / (2 * e * res)).toBeCloseTo(s.sx, 6);
          expect((read(g, fx, fz + e).y - read(g, fx, fz - e).y) / (2 * e * res)).toBeCloseTo(s.sz, 6);
        }
        // the line halfway between centres 2 and 3 along x: just before it and just after
        const a = read(g, 2.5 - 1e-9, fz), b = read(g, 2.5 + 1e-9, fz);
        expect(Math.abs(a.y - b.y)).toBeLessThan(1e-8);
        expect(Math.abs(a.sx - b.sx)).toBeLessThan(1e-7);
        expect(Math.abs(a.sz - b.sz)).toBeLessThan(1e-7);
        lines++;
      }
    }
    expect(lines).toBe(800);
  });

  test("counts cells past the grid's edge 0, and reads 0 off its square", () => {
    // a lone 1 at the first corner: at its own centre, along each axis, 1/8 of the nothing past the
    // edge, 3/4 of it and 1/8 of the 0 after it
    const g = filled((i, j) => (i === 0 && j === 0 ? 1 : 0));
    expect(read(g, 0, 0).y).toBeCloseTo(0.75 * 0.75, 12);
    // half a cell on, 0.5 rounds to centre 1, the point 1/2 before it: 1/2 of centre 0, 1/2 of centre
    // 1 and none of centre 2, along each axis
    expect(read(g, 0.5, 0.5).y).toBeCloseTo(0.5 * 0.5, 12);
    // a quarter of a cell short of its centre, inside the square: 0 rounds to centre 0, t = -1/4, so
    // (1/2 + 1/4)^2 / 2 of the nothing before, 3/4 - 1/16 of it and (1/2 - 1/4)^2 / 2 of the 0 after
    expect(read(g, -0.25, 0).y).toBeCloseTo((0.75 - 1 / 16) * 0.75, 12);
    // past the square's edge, half a cell out from the outer centres, it reads nothing
    for (const [fx, fz] of [[-0.51, 0], [0, -0.51], [n - 0.49, 3], [3, n - 0.49]] as const) {
      const off = read(filled(() => 1), fx, fz);
      expect([off.y, off.sx, off.sz]).toStrictEqual([0, 0, 0]);
    }
    // right on each of the four edges of the square, a grid of 1s still reads 0.5 (half weight on the outermost centre)
    for (const [fx, fz] of [[-0.5, 2], [2, -0.5], [n - 0.5, 2], [2, n - 0.5]] as const) {
      expect(read(filled(() => 1), fx, fz).y).toBeCloseTo(0.5, 12);
    }
  });

  test("runs on across its outermost centres and comes down to 0, slope and all, at the square's edge where the outermost cells are 0", () => {
    // generated grids with the outermost cells 0 and the next ones not: across each outermost centre
    // it runs on, and just inside each edge it reads within rounding of 0, as off the square
    const next = seededRandom(64);
    let edges = 0;
    for (let m = 0; m < 20; m++) {
      const g = filled((i, j) => (i === 0 || j === 0 || i === n - 1 || j === n - 1 ? 0 : 0.5 + next()));
      const along = 1 + next() * (n - 3), e = 1e-9;
      for (const [a, b] of [[[-e, along], [e, along]], [[along, -e], [along, e]], [[n - 1 - e, along], [n - 1 + e, along]], [[along, n - 1 - e], [along, n - 1 + e]]] as const) {
        const p = read(g, a[0], a[1]), q = read(g, b[0], b[1]);
        expect(Math.abs(p.y - q.y)).toBeLessThan(1e-8);
        expect(Math.abs(p.sx - q.sx) + Math.abs(p.sz - q.sz)).toBeLessThan(1e-7);
      }
      for (const [fx, fz] of [[-0.5 + 1e-12, along], [along, -0.5 + 1e-12], [n - 0.5 - 1e-12, along], [along, n - 0.5 - 1e-12]] as const) {
        const s = read(g, fx, fz);
        expect(Math.max(Math.abs(s.y), Math.abs(s.sx * res), Math.abs(s.sz * res))).toBeLessThan(1e-11);
        edges++;
      }
    }
    expect(edges).toBe(80);
  });
});

describe("newGridCell and splineBends", () => {
  test("newGridCell initializes every corner empty and full false", () => {
    expect(newGridCell()).toStrictEqual({ a: NONE, b: NONE, c: NONE, d: NONE, full: false, top: NONE });
  });

  test("splineBends matches exact second and mixed differences over an asymmetric grid at non-unit res", () => {
    const n = 4, res = 0.5;
    const g = Float64Array.from([
      2, -1, 3, 5,
      -4, 7, -2, 1,
      6, 0, -5, 4,
      1, -3, 2, -6,
    ]);
    const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= n || j >= n ? 0 : held(g[j * n + i], j * n + i, g.length));
    const mix = (i: number, j: number): number => Math.abs(at(i + 1, j + 1) - at(i, j + 1) - at(i + 1, j) + at(i, j));
    const got = splineBends(g, n, res);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const c = at(i, j);
      const xx = at(i - 1, j) - 2 * c + at(i + 1, j);
      const zz = at(i, j - 1) - 2 * c + at(i, j + 1);
      const across = Math.max(mix(i - 1, j - 1), mix(i, j - 1), mix(i - 1, j), mix(i, j));
      expect(got.rise[k]).toBe((Math.max(0, xx, zz) + across) / (res * res));
      expect(got.fall[k]).toBe((Math.max(0, -xx, -zz) + across) / (res * res));
    }
  });
});

describe("pyramidMax", () => {
  test("returns 0 when the clamped index range is empty along either axis, and bounds non-empty ranges", () => {
    const n = 8;
    const grid = Float64Array.from({ length: n * n }, (_, k) => k + 1);
    const levels = maxPyramid(grid, n);
    // empty along i (li > hi) and empty along j (lj > hj), including wide span on the other axis
    expect(pyramidMax(levels, n, -4, 0, -1, 2)).toBe(0);
    expect(pyramidMax(levels, n, 1, 0, 0, 7)).toBe(0);
    expect(pyramidMax(levels, n, 0, n, 2, n + 2)).toBe(0);
    expect(pyramidMax(levels, n, 0, 1, 7, 0)).toBe(0);
    // single-cell queries (li === hi, lj === hj) and clamped upper index past n - 1
    expect(pyramidMax(levels, n, 2, 0, 2, 0)).toBe(3);
    expect(pyramidMax(levels, n, 0, 2, 0, 2)).toBe(17);
    expect(pyramidMax(levels, n, 6, 0, n + 2, 0)).toBe(8);
    expect(pyramidMax(levels, n, 0, 6, 0, n + 2)).toBe(57);
    expect(pyramidMax(levels, n, 0, 0, n - 1, n - 1)).toBe(64);

    // exact level selection along i alone and j alone:
    // spike at (3, 0) shares level-1 block with (2, 0), so (0..2, 0) steps to level 1 and reads 100
    const spikeX = new Float64Array(n * n);
    spikeX[3] = 100;
    const lvX = maxPyramid(spikeX, n);
    expect(pyramidMax(lvX, n, 0, 0, 2, 0)).toBe(100);
    // spike at (0, 0) shares level-1 block with (1, 0), but (1..2, 0) spans <= 2 at level 0 and stays at 0
    const spikeX0 = new Float64Array(n * n);
    spikeX0[0] = 100;
    const lvX0 = maxPyramid(spikeX0, n);
    expect(pyramidMax(lvX0, n, 1, 0, 2, 0)).toBe(0);

    // symmetrically along j alone
    const spikeZ = new Float64Array(n * n);
    spikeZ[3 * n] = 100;
    const lvZ = maxPyramid(spikeZ, n);
    expect(pyramidMax(lvZ, n, 0, 0, 0, 2)).toBe(100);
    const spikeZ0 = new Float64Array(n * n);
    spikeZ0[0] = 100;
    const lvZ0 = maxPyramid(spikeZ0, n);
    expect(pyramidMax(lvZ0, n, 0, 1, 0, 2)).toBe(0);
  });

  test("blur handles Float32Array inputs and skips empty interior columns between separated impulses", () => {
    const n = 8;
    const f32 = new Float32Array(n * n);
    f32[0] = 4;
    f32[n * n - 1] = 8;
    const outF32 = blur(f32, n, 1);
    const outF64 = blur(Float64Array.from(f32), n, 1);
    expect(Array.from(outF32)).toStrictEqual(Array.from(outF64));
    expect(outF32[0]).toBeGreaterThan(0);
    // Middle column 4 has zero horizontal blur across all rows and stays 0 after vertical pass.
    for (let j = 0; j < n; j++) expect(outF32[j * n + 4]).toBe(0);
    // dilate skips empty grids and empty interior columns between separated impulses.
    const emptyDilate = dilate(new Float32Array(n * n).fill(NONE), n, 1);
    expect(emptyDilate.every(v => v === NONE)).toBe(true);
    const sep = new Float32Array(n * n).fill(NONE);
    sep[0] = 2;
    sep[n * n - 1] = 5;
    const dilated = dilate(sep, n, 1);
    expect(dilated[0]).toBe(2);
    expect(dilated[n * n - 1]).toBe(5);
    for (let j = 0; j < n; j++) expect(dilated[j * n + 4]).toBe(NONE);
    // slopeLimit handles both Float32Array and Float64Array inputs identically within float32 precision.
    const f32Slope = new Float32Array(16).fill(NONE);
    f32Slope[0] = 2;
    const f64Slope = Float64Array.from(f32Slope);
    slopeLimit(f32Slope, 4, 0.5, 1);
    slopeLimit(f64Slope, 4, 0.5, 1);
    for (let k = 0; k < 16; k++) expect(f32Slope[k]).toBeCloseTo(held(f64Slope[k], k, 16), 5);
  });
});
