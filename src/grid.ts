/**
 * Height grids rasterised from real triangles, shared by everything the centipede stands on that is
 * a mesh: the low stones (stones.ts) and the scanned trees (tree-shape.ts). Each grid is n x n
 * cell-centred samples at (ox, oz) with cells res across, row by row along z.
 */
import { held } from "./util.js";

/** A cell no triangle covers. */
export const NONE = -1e9;

/**
 * The highest point of the triangles over each cell centre of an n x n grid at (ox, oz).
 *
 * Args:
 *   tris (Float32Array): 9 floats per triangle.
 *   ox (number): the grid's x origin.
 *   oz (number): the grid's z origin.
 *   n (number): cells per side.
 *   res (number): cell size.
 *
 * Returns:
 *   Float32Array: n * n heights, row by row along z; NONE where no triangle covers a cell centre.
 */
export function rasterTop(tris: Float32Array, ox: number, oz: number, n: number, res: number): Float32Array {
  const out = new Float32Array(n * n).fill(NONE), corner = (k: number): number => held(tris[k], k, tris.length);
  for (let t = 0; t < tris.length; t += 9) {
    const ax = corner(t), ay = corner(t + 1), az = corner(t + 2);
    const bx = corner(t + 3), by = corner(t + 4), bz = corner(t + 5);
    const cx = corner(t + 6), cy = corner(t + 7), cz = corner(t + 8);
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    // seen exactly edge-on from above it has no footprint (and its weights would divide by 0); one
    // standing nearly on edge still covers the centres along its thin footprint, at its own heights
    if (det === 0) continue;
    // the cell centres inside the triangle's box: from the first at or past its near side to one
    // past the last at or before its far side, clipped to the grid
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - ox) / res - 0.5));
    const iEnd = Math.min(n, Math.floor((Math.max(ax, bx, cx) - ox) / res + 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz) / res - 0.5));
    const jEnd = Math.min(n, Math.floor((Math.max(az, bz, cz) - oz) / res + 0.5));
    for (let j = j0; j < jEnd; j++) {
      const pz = oz + (j + 0.5) * res;
      for (let i = i0; i < iEnd; i++) {
        const px = ox + (i + 0.5) * res;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        // the plane taken from a, so a level triangle's height is its corners' exactly
        const y = ay + l2 * (by - ay) + l3 * (cy - ay), k = j * n + i;
        out[k] = Math.max(held(out[k], k, out.length), y);
      }
    }
  }
  return out;
}

/**
 * Raise each cell of an n x n grid at (ox, oz) that a triangle's edge crosses, in plan, to the edge's
 * highest point inside it. A face standing upright covers no cell centre in plan, so rasterTop leaves
 * it out; its edges still pass through every cell it stands in. Each edge is walked cell by cell
 * (Amanatides and Woo, "A Fast Voxel Traversal Algorithm for Ray Tracing", 1987), its height linear
 * along it, so its highest point in a cell is at the cell's entry or exit. An edge through a grid
 * corner exactly touches all four cells round it, and raises the two it does not pass into to its
 * height at the corner.
 *
 * Args:
 *   tris (Float32Array): 9 floats per triangle.
 *   ox (number): the grid's x origin.
 *   oz (number): the grid's z origin.
 *   n (number): cells per side.
 *   res (number): cell size.
 *   out (Float32Array): n * n heights, raised in place.
 */
export function raiseEdges(tris: Float32Array, ox: number, oz: number, n: number, res: number, out: Float32Array): void {
  // cell (i, j), where it is on the grid, raised to the higher of two heights
  const raise = (i: number, j: number, a: number, b: number): void => {
    const k = j * n + i;
    if (i >= 0 && j >= 0 && i < n && j < n) out[k] = Math.max(held(out[k], k, out.length), a, b);
  };
  const corner = (k: number): number => held(tris[k], k, tris.length);
  for (let t = 0; t < tris.length; t += 9) for (const [p, q] of EDGES) {
    const a = t + p, b = t + q;
    const gx = (corner(a) - ox) / res, gz = (corner(a + 2) - oz) / res, ya = corner(a + 1);
    const dx = (corner(b) - ox) / res - gx, dz = (corner(b + 2) - oz) / res - gz, dy = corner(b + 1) - ya;
    let i = Math.floor(gx), j = Math.floor(gz), from = 0;
    const si = Math.sign(dx), sj = Math.sign(dz), di = Math.abs(1 / dx), dj = Math.abs(1 / dz);
    // the edge's parameter where it next crosses a column line, and a row line (never, along neither)
    let nextI = si === 0 ? Infinity : (si === 1 ? i + 1 - gx : gx - i) * di;
    let nextJ = sj === 0 ? Infinity : (sj === 1 ? j + 1 - gz : gz - j) * dj;
    for (;;) {
      const to = Math.min(nextI, nextJ, 1), y = ya + dy * to;
      raise(i, j, ya + dy * from, y);
      if (to >= 1) break;
      // the line it crosses next: a column's, or a row's. Through a corner it crosses both at once and
      // touches the two cells beside the corner as well: it raises the one across the row line here, steps
      // across the column line, and the next turn, the row line crossed at that same parameter, raises the
      // other on its way into the cell across the corner
      if (nextI === nextJ) raise(i, j + sj, y, y);
      if (nextI <= nextJ) { i += si; nextI += di; } else { j += sj; nextJ += dj; }
      from = to;
    }
  }
}

/** Each edge of a triangle of 9 floats, as the offsets of its two corners. */
const EDGES = [[0, 3], [3, 6], [6, 0]] as const;

/** A square max filter of half-width r cells over an n x n grid, as two separable passes. */
export function dilate(src: Float32Array, n: number, r: number): Float32Array {
  // the highest of the cells within r of `centre` along one line, cell(m) reading its m-th cell
  const most = (centre: number, cell: (m: number) => number): number => {
    let m = NONE;
    for (let k = Math.max(0, centre - r); k <= Math.min(n - 1, centre + r); k++) m = Math.max(m, cell(k));
    return m;
  };
  const fromSrc = (k: number): number => held(src[k], k, src.length);
  const rows = Float32Array.from({ length: n * n }, (_, k) => most(k % n, i => fromSrc(k - k % n + i)));
  const fromRows = (k: number): number => held(rows[k], k, rows.length);
  return Float32Array.from({ length: n * n }, (_, k) => most(Math.floor(k / n), j => fromRows(j * n + k % n)));
}

/**
 * h(p) = max over q of h(q) - slope * |p - q|, by a two-pass 8-neighbour chamfer sweep, in place.
 *
 * Args:
 *   h (Float32Array): an n x n grid of heights, rewritten.
 *   n (number): cells per side.
 *   res (number): cell size.
 *   slope (number): the steepest descent allowed.
 *
 * Returns:
 *   Float32Array: h.
 */
export function slopeLimit(h: Float32Array, n: number, res: number, slope: number): Float32Array {
  const a = slope * res, d = slope * res * Math.SQRT2;
  const lift = (k: number, from: number, drop: number): void => {
    h[k] = Math.max(held(h[k], k, h.length), held(h[from], from, h.length) - drop);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (i > 0) lift(k, k - 1, a);
    if (j > 0) {
      lift(k, k - n, a);
      if (i > 0) lift(k, k - n - 1, d);
      if (i < n - 1) lift(k, k - n + 1, d);
    }
  }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
    const k = j * n + i;
    if (i < n - 1) lift(k, k + 1, a);
    if (j < n - 1) {
      lift(k, k + n, a);
      if (i < n - 1) lift(k, k + n + 1, d);
      if (i > 0) lift(k, k + n - 1, d);
    }
  }
  return h;
}

/**
 * A box mean of half-width r cells over an n x n grid, as two separable passes (run twice it is
 * close to a Gaussian); the window shrinks at the grid's edges. Rounds off the ramp's kinks so the
 * body's pitch changes gradually and rigid plates stay on it.
 */
export function blur(h: Float32Array, n: number, r: number): Float32Array {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  const pass = (src: Float32Array, dst: Float32Array, idx: (line: number, i: number) => number): void => {
    for (let line = 0; line < n; line++) {
      // the line's i-th cell of src
      const cell = (i: number): number => { const k = idx(line, i); return held(src[k], k, src.length); };
      let s = 0;
      for (let k = 0; k <= Math.min(n - 1, r); k++) s += cell(k);
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - r), hi = Math.min(n - 1, i + r);
        dst[idx(line, i)] = s / (hi - lo + 1);
        if (i + r + 1 < n) s += cell(i + r + 1);
        if (i - r >= 0) s -= cell(i - r);
      }
    }
  };
  pass(h, tmp, (j, i) => j * n + i);
  pass(tmp, out, (i, j) => j * n + i);
  return out;
}

/**
 * Bilinear over a grid of cell-centred samples; where some corners are empty (a stone's or a root's
 * rim), the highest filled corner, so a foot near the edge stands on the mesh rather than in it.
 *
 * Returns:
 *   number: the height, or NONE off the grid or where all four corners are empty.
 */
export function sample(grid: Float32Array, ox: number, oz: number, n: number, res: number, x: number, z: number): number {
  const fx = (x - ox) / res - 0.5, fz = (z - oz) / res - 0.5;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return NONE;
  const tx = fx - i, tz = fz - j, k = j * n + i, cell = (c: number): number => held(grid[c], c, grid.length);
  const a = cell(k), b = cell(k + 1), c = cell(k + n), d = cell(k + n + 1);
  if (a > NONE && b > NONE && c > NONE && d > NONE) {
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  return Math.max(a, b, c, d);
}
