/**
 * Height grids rasterised from real triangles, shared by everything the centipede stands on that is
 * a mesh: the low stones (stones.ts) and the scanned trees (tree-shape.ts). Each grid is n x n
 * cell-centred samples at (ox, oz) with cells res across, row by row along z.
 */
import { held } from "./held.js";

/** A cell no triangle covers. */
export const NONE = -1e9;

/** Four corners of a height cell, including sample's flat rim convention. */
export interface GridCell {
  a: number; b: number; c: number; d: number;
  full: boolean;
  top: number;
}

/** Scratch storage for a grid cell; readGridCell fills every field. */
export const newGridCell = (): GridCell => ({ a: NONE, b: NONE, c: NONE, d: NONE, full: false, top: NONE });

/** Read a valid cell once, sharing the bilinear versus flat partial-cell rule across queries. */
export function readGridCell(heights: Float32Array | Float64Array, n: number, i: number, j: number, out: GridCell): GridCell {
  const k = j * n + i, kb = k + 1, kc = k + n, kd = k + n + 1;
  out.a = held(heights[k], k, heights.length);
  out.b = held(heights[kb], kb, heights.length);
  out.c = held(heights[kc], kc, heights.length);
  out.d = held(heights[kd], kd, heights.length);
  out.full = out.a > NONE && out.b > NONE && out.c > NONE && out.d > NONE;
  out.top = Math.max(out.a, out.b, out.c, out.d);
  return out;
}

/** A cell's bilinear height, or its highest filled corner where it is partial. */
export function cellHeight(cell: GridCell, u: number, w: number): number {
  const { a, b, c, d } = cell;
  return cell.full ? (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w : cell.top;
}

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
  const out = new Float32Array(n * n).fill(NONE);
  const tView = new DataView(tris.buffer, tris.byteOffset, tris.byteLength);
  const oView = new DataView(out.buffer);
  const invRes = 1 / res;
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tView.getFloat32(t << 2, LITTLE_ENDIAN);
    const ay = tView.getFloat32((t + 1) << 2, LITTLE_ENDIAN);
    const az = tView.getFloat32((t + 2) << 2, LITTLE_ENDIAN);
    const bx = tView.getFloat32((t + 3) << 2, LITTLE_ENDIAN);
    const by = tView.getFloat32((t + 4) << 2, LITTLE_ENDIAN);
    const bz = tView.getFloat32((t + 5) << 2, LITTLE_ENDIAN);
    const cx = tView.getFloat32((t + 6) << 2, LITTLE_ENDIAN);
    const cy = tView.getFloat32((t + 7) << 2, LITTLE_ENDIAN);
    const cz = tView.getFloat32((t + 8) << 2, LITTLE_ENDIAN);
    const bzCz = bz - cz, cxBx = cx - bx, czAz = cz - az, axCx = ax - cx;
    const det = bzCz * axCx + cxBx * (az - cz);
    // seen exactly edge-on from above it has no footprint (and its weights would divide by 0); one
    // standing nearly on edge still covers the centres along its thin footprint, at its own heights
    if (det === 0) continue;
    // the cell centres inside the triangle's box: from the first at or past its near side to one
    // past the last at or before its far side, clipped to the grid
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - ox) * invRes - 0.5));
    const iEnd = Math.min(n, Math.floor((Math.max(ax, bx, cx) - ox) * invRes + 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz) * invRes - 0.5));
    const jEnd = Math.min(n, Math.floor((Math.max(az, bz, cz) - oz) * invRes + 0.5));
    const byAy = by - ay, cyAy = cy - ay;
    for (let j = j0; j < jEnd; j++) {
      const pz = oz + (j + 0.5) * res, dz = pz - cz, row = j * n;
      for (let i = i0; i < iEnd; i++) {
        const px = ox + (i + 0.5) * res, dx = px - cx;
        const l1 = (bzCz * dx + cxBx * dz) / det;
        const l2 = (czAz * dx + axCx * dz) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        // the plane taken from a, so a level triangle's height is its corners' exactly
        const y = ay + l2 * byAy + l3 * cyAy, k = row + i;
        if (y > oView.getFloat32(k << 2, LITTLE_ENDIAN)) out[k] = y;
      }
    }
  }
  return out;
}

export function raiseEdges(tris: Float32Array, ox: number, oz: number, n: number, res: number, out: Float32Array): void {
  const tView = new DataView(tris.buffer, tris.byteOffset, tris.byteLength);
  const oView = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const raise = (i: number, j: number, a: number, b: number): void => {
    if (i >= 0 && j >= 0 && i < n && j < n) {
      const k = j * n + i;
      const hi = a > b ? a : b;
      if (hi > oView.getFloat32(k << 2, LITTLE_ENDIAN)) out[k] = hi;
    }
  };
  for (let t = 0; t < tris.length; t += 9) for (const [p, q] of EDGES) {
    const a = t + p, b = t + q;
    const gx = (tView.getFloat32(a << 2, LITTLE_ENDIAN) - ox) / res;
    const ya = tView.getFloat32((a + 1) << 2, LITTLE_ENDIAN);
    const gz = (tView.getFloat32((a + 2) << 2, LITTLE_ENDIAN) - oz) / res;
    const dx = (tView.getFloat32(b << 2, LITTLE_ENDIAN) - ox) / res - gx;
    const dy = tView.getFloat32((b + 1) << 2, LITTLE_ENDIAN) - ya;
    const dz = (tView.getFloat32((b + 2) << 2, LITTLE_ENDIAN) - oz) / res - gz;
    let i = Math.floor(gx), j = Math.floor(gz), from = 0;
    const si = Math.sign(dx), sj = Math.sign(dz), di = Math.abs(1 / dx), dj = Math.abs(1 / dz);
    let nextI = si === 0 ? Infinity : (si === 1 ? i + 1 - gx : gx - i) * di;
    let nextJ = sj === 0 ? Infinity : (sj === 1 ? j + 1 - gz : gz - j) * dj;
    for (;;) {
      const to = Math.min(nextI, nextJ, 1), y = ya + dy * to;
      raise(i, j, ya + dy * from, y);
      if (to >= 1) break;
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
  const size = n * n;
  const rows = new Float32Array(size).fill(NONE);
  const out = new Float32Array(size).fill(NONE);
  const sView = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const rView = new DataView(rows.buffer);
  let minCol = n, maxCol = -1, minRow = n, maxRow = -1;
  for (let j = 0; j < n; j++) {
    const start = j * n;
    let first = -1, last = -1;
    for (let i = 0; i < n; i++) {
      if (sView.getFloat32((start + i) << 2, LITTLE_ENDIAN) > NONE) { if (first === -1) first = i; last = i; }
    }
    if (first === -1) continue;
    if (j < minRow) minRow = j;
    maxRow = j;
    const i0 = first > r ? first - r : 0, i1 = last + r < n ? last + r : n - 1;
    if (i0 < minCol) minCol = i0;
    if (i1 > maxCol) maxCol = i1;
    for (let i = i0; i <= i1; i++) {
      const a = i - r > first ? i - r : first, b = i + r < last ? i + r : last;
      let m = NONE;
      for (let k = start + a, end = start + b; k <= end; k++) {
        const v = sView.getFloat32(k << 2, LITTLE_ENDIAN);
        if (v > m) m = v;
      }
      rows[start + i] = m;
    }
  }
  if (minRow > maxRow) return out;
  for (let col = minCol; col <= maxCol; col++) {
    let first = -1, last = -1;
    for (let j = minRow; j <= maxRow; j++) {
      if (rView.getFloat32((j * n + col) << 2, LITTLE_ENDIAN) > NONE) { if (first === -1) first = j; last = j; }
    }
    if (first === -1) continue;
    const j0 = first > r ? first - r : 0, j1 = last + r < n ? last + r : n - 1;
    for (let j = j0; j <= j1; j++) {
      const a = j - r > first ? j - r : first, b = j + r < last ? j + r : last;
      let m = NONE;
      for (let k = a * n + col, end = b * n + col; k <= end; k += n) {
        const v = rView.getFloat32(k << 2, LITTLE_ENDIAN);
        if (v > m) m = v;
      }
      out[j * n + col] = m;
    }
  }
  return out;
}

/**
 * h(p) = max over q of h(q) - slope * |p - q|, by a two-pass 8-neighbour chamfer sweep, in place.
 *
 * Args:
 *   h (Float32Array | Float64Array): an n x n grid of heights, rewritten: in a Float64Array, as a
 *     slope bound built on it needs, neighbours then differ by the slope times their distance to
 *     within a double's rounding.
 *   n (number): cells per side.
 *   res (number): cell size.
 *   slope (number): the steepest descent allowed.
 *
 * Returns:
 *   Float32Array | Float64Array: h.
 */
export function slopeLimit<T extends Float32Array | Float64Array>(h: T, n: number, res: number, slope: number): T {
  const a = slope * res, d = slope * res * Math.SQRT2;
  const view = new DataView(h.buffer, h.byteOffset, h.byteLength);
  const isF64 = h instanceof Float64Array;
  const read = isF64
    ? (k: number): number => view.getFloat64(k << 3, LITTLE_ENDIAN)
    : (k: number): number => view.getFloat32(k << 2, LITTLE_ENDIAN);
  for (let j = 0; j < n; j++) {
    const row = j * n;
    for (let i = 0; i < n; i++) {
      const k = row + i;
      let v = read(k);
      if (i > 0) { const c = read(k - 1) - a; if (c > v) v = c; }
      if (j > 0) {
        const up = read(k - n) - a; if (up > v) v = up;
        if (i > 0) { const ul = read(k - n - 1) - d; if (ul > v) v = ul; }
        if (i < n - 1) { const ur = read(k - n + 1) - d; if (ur > v) v = ur; }
      }
      h[k] = v;
    }
  }
  for (let j = n - 1; j >= 0; j--) {
    const row = j * n;
    for (let i = n - 1; i >= 0; i--) {
      const k = row + i;
      let v = read(k);
      if (i < n - 1) { const c = read(k + 1) - a; if (c > v) v = c; }
      if (j < n - 1) {
        const dn = read(k + n) - a; if (dn > v) v = dn;
        if (i < n - 1) { const dr = read(k + n + 1) - d; if (dr > v) v = dr; }
        if (i > 0) { const dl = read(k + n - 1) - d; if (dl > v) v = dl; }
      }
      h[k] = v;
    }
  }
  return h;
}

/**
 * A box mean of half-width r cells over an n x n grid, as two separable passes (run twice it is
 * close to a Gaussian); the window shrinks at the grid's edges. Rounds off the ramp's kinks so the
 * body's pitch changes gradually and rigid plates stay on it. Each mean is held in a double, so a
 * bound on how far neighbours differ survives it to within a double's rounding. Each sum reads only
 * its own window: subtracting departed samples from a rolling sum leaves signed roundoff in empty
 * windows, inventing support where the body's grid must be exactly zero (board task 8323859c).
 */
/** Inclusive active index bounds of a sparse n x n grid; empty when minI > maxI. */
export interface GridBounds {
  readonly minI: number;
  readonly maxI: number;
  readonly minJ: number;
  readonly maxJ: number;
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
let _blurTmp = new Float64Array(0);
let _blurTmpView = new DataView(_blurTmp.buffer);

export function blur(h: Float32Array | Float64Array, n: number, r: number, bounds?: GridBounds): Float64Array {
  const size = n * n;
  if (_blurTmp.length < size) {
    _blurTmp = new Float64Array(size);
    _blurTmpView = new DataView(_blurTmp.buffer);
  }
  const tmp = _blurTmp, tmpView = _blurTmpView, out = new Float64Array(size);
  const hView = new DataView(h.buffer, h.byteOffset, h.byteLength);
  const isF64 = h instanceof Float64Array;
  const rowLo = bounds ? bounds.minJ : 0, rowHi = bounds ? bounds.maxJ : n - 1;
  const scanLo = bounds ? bounds.minI : 0, scanHi = bounds ? bounds.maxI : n - 1;
  let minRow = n, maxRow = -1, minCol = n, maxCol = -1;
  for (let line = rowLo; line <= rowHi; line++) {
    const start = line * n;
    let first = -1, last = -1;
    if (isF64) {
      for (let i = scanLo; i <= scanHi; i++) {
        if (hView.getFloat64((start + i) << 3, LITTLE_ENDIAN) !== 0) { if (first === -1) first = i; last = i; }
      }
    } else {
      for (let i = scanLo; i <= scanHi; i++) {
        if (hView.getFloat32((start + i) << 2, LITTLE_ENDIAN) !== 0) { if (first === -1) first = i; last = i; }
      }
    }
    if (first === -1) {
      tmp.fill(0, start + Math.max(0, scanLo - r), start + Math.min(n, scanHi + r + 1));
      continue;
    }
    if (line < minRow) minRow = line;
    maxRow = line;
    const i0 = first > r ? first - r : 0, i1 = last + r < n ? last + r : n - 1;
    const clearLo = scanLo > r ? scanLo - r : 0, clearHi = scanHi + r < n ? scanHi + r : n - 1;
    if (i0 > clearLo) tmp.fill(0, start + clearLo, start + i0);
    if (i1 < clearHi) tmp.fill(0, start + i1 + 1, start + clearHi + 1);
    if (i0 < minCol) minCol = i0;
    if (i1 > maxCol) maxCol = i1;
    for (let i = i0; i <= i1; i++) {
      const lo = i > r ? i - r : 0, hi = i + r < n ? i + r : n - 1;
      const a = lo > first ? lo : first, b = hi < last ? hi : last;
      let s = 0;
      // Retain ascending summation order, including at clipped edges.
      if (isF64) {
        for (let k = start + a, end = start + b; k <= end; k++) s += hView.getFloat64(k << 3, LITTLE_ENDIAN);
      } else {
        for (let k = start + a, end = start + b; k <= end; k++) s += hView.getFloat32(k << 2, LITTLE_ENDIAN);
      }
      tmp[start + i] = s / (hi - lo + 1);
    }
  }
  if (minRow > maxRow) return out;
  for (let col = minCol; col <= maxCol; col++) {
    let first = -1, last = -1;
    for (let j = minRow; j <= maxRow; j++) {
      if (tmpView.getFloat64((j * n + col) << 3, LITTLE_ENDIAN) !== 0) { if (first === -1) first = j; last = j; }
    }
    if (first === -1) continue;
    const j0 = first > r ? first - r : 0, j1 = last + r < n ? last + r : n - 1;
    for (let j = j0; j <= j1; j++) {
      const lo = j > r ? j - r : 0, hi = j + r < n ? j + r : n - 1;
      const a = lo > first ? lo : first, b = hi < last ? hi : last;
      let s = 0;
      for (let k = col + a * n, end = col + b * n; k <= end; k += n) s += tmpView.getFloat64(k << 3, LITTLE_ENDIAN);
      out[j * n + col] = s / (hi - lo + 1);
    }
  }
  return out;
}

/**
 * Bilinear over a grid of cell-centred samples; where some corners are empty (a stone's or a root's
 * rim), the highest filled corner, so a foot near the edge stands on the mesh rather than in it.
 *
 * Returns:
 *   number: the height, or NONE off the grid or where all four corners are empty.
 */
export function sample(grid: Float32Array | Float64Array, ox: number, oz: number, n: number, res: number, x: number, z: number): number {
  const fx = (x - ox) / res - 0.5, fz = (z - oz) / res - 0.5;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return NONE;
  const tx = fx - i, tz = fz - j;
  return cellHeight(readGridCell(grid, n, i, j, _sampleCell), tx, tz);
}

const _sampleCell = newGridCell();

/** A height field's height at a point, and how fast it rises there going along x and along z. */
export interface FieldSlope { y: number; sx: number; sz: number }

/** The quadratic B-spline's weights on the centres before, at and after the nearest, t cells past it, and their rates of change with t. */
const weights = (t: number, w: Float64Array, dw: Float64Array): void => {
  w[0] = 0.5 * (0.5 - t) ** 2; w[1] = 0.75 - t * t; w[2] = 0.5 * (0.5 + t) ** 2;
  dw[0] = t - 0.5; dw[1] = -2 * t; dw[2] = 0.5 + t;
};
const _wx = new Float64Array(3), _wz = new Float64Array(3), _dx = new Float64Array(3), _dz = new Float64Array(3);

/**
 * The quadratic B-spline over a grid of full cell-centred samples, with its slope, over the grid's
 * square; cells past the grid's edge count 0. Along each axis it weighs the three centres nearest the
 * point by (1/2 - t)^2 / 2, 3/4 - t^2 and (1/2 + t)^2 / 2, t the point's offset from the nearest in
 * cells. Unlike sample's bilinear blend, whose slope turns at once at every row and column of centres,
 * its slope runs on continuously, a blend of neighbouring cells' differences, so it is no steeper
 * along either axis than the steepest of them, and turns no faster than splineBends says; and its
 * weights' mean along each axis is the point and their spread a quarter of a square cell, as the
 * bilinear blend's is at most. At the square's edge it weighs only the outermost cells and the 0s past
 * them, so where the outermost cells are 0 it comes down to 0, slope and all, there: continuous with
 * the 0 off the square.
 *
 * Args:
 *   grid (Float64Array): n * n samples, row by row along z, none empty.
 *   ox, oz (number): the grid's origin.
 *   n (number): cells per side.
 *   res (number): cell size.
 *   x, z (number): where it is read.
 *   out (FieldSlope): written and returned.
 *
 * Returns:
 *   FieldSlope: out; 0, 0 and 0 off the grid's square.
 */
export function spline(grid: Float64Array, ox: number, oz: number, n: number, res: number, x: number, z: number, out: FieldSlope): FieldSlope {
  out.y = 0; out.sx = 0; out.sz = 0;
  const fx = (x - ox) / res - 0.5, fz = (z - oz) / res - 0.5;
  if (fx < -0.5 || fz < -0.5 || fx > n - 0.5 || fz > n - 0.5) return out;
  const i = Math.round(fx), j = Math.round(fz);
  weights(fx - i, _wx, _dx); weights(fz - j, _wz, _dz);
  for (let b = 0; b < 3; b++) {
    const row = j + b - 1;
    if (row < 0 || row >= n) continue;
    const wz = held(_wz[b], b, 3), dz = held(_dz[b], b, 3);
    for (let a = 0; a < 3; a++) {
      const col = i + a - 1;
      if (col < 0 || col >= n) continue;
      const k = row * n + col, v = held(grid[k], k, grid.length), wx = held(_wx[a], a, 3);
      out.y += wx * wz * v;
      out.sx += held(_dx[a], a, 3) * wz * v;
      out.sz += wx * dz * v;
    }
  }
  out.sx /= res; out.sz /= res;
  return out;
}

/** How fast a spline's slope may turn near each cell centre, its way curving up (a hollow) and down (a crest), each n * n. */
export interface SplineBends { readonly rise: Float64Array; readonly fall: Float64Array }

/**
 * How fast spline's slope may turn, for each unit across the ground, near each cell centre, curving
 * up and curving down: the cell's largest second difference along an axis (rise) or its largest
 * negated (fall), at least 0, plus the largest mixed difference of the four 2 x 2 blocks holding it,
 * over res^2; cells past the grid's edge count 0. Where a point's nearest centre is (i, j), spline's
 * second derivative along x is a blend of the second differences along x at (i, j - 1), (i, j) and
 * (i, j + 1), along z likewise, and across both a blend of the mixed differences of the four blocks
 * holding (i, j). A 2 x 2 symmetric matrix's largest eigenvalue is at most its larger diagonal entry
 * plus its off-diagonal one's size, so the field there curves up along no line faster than the most
 * rise over the 3 x 3 cells round (i, j), and down no faster than the most fall.
 *
 * Args:
 *   grid (Float64Array): n * n samples, row by row along z.
 *   n (number): cells per side.
 *   res (number): cell size.
 *
 * Returns:
 *   SplineBends: n * n bounds each, row by row along z.
 */
export function splineBends(grid: Float64Array, n: number, res: number, bounds?: GridBounds): SplineBends {
  const rise = new Float64Array(n * n), fall = new Float64Array(n * n), r2 = res * res;
  const gv = new DataView(grid.buffer, grid.byteOffset, grid.byteLength);
  let minI = n, maxI = -1, minJ = n, maxJ = -1;
  if (bounds !== undefined) {
    minI = bounds.minI; maxI = bounds.maxI; minJ = bounds.minJ; maxJ = bounds.maxJ;
  } else {
    for (let j = 0; j < n; j++) {
      const row = j * n;
      for (let i = 0; i < n; i++) {
        if (gv.getFloat64((row + i) << 3, LITTLE_ENDIAN) !== 0) {
          if (i < minI) minI = i;
          if (i > maxI) maxI = i;
          if (j < minJ) minJ = j;
          maxJ = j;
        }
      }
    }
  }
  if (minJ > maxJ) return { rise, fall };
  const j0 = minJ > 0 ? minJ - 1 : 0, j1 = maxJ + 1 < n ? maxJ + 1 : n - 1;
  const i0 = minI > 0 ? minI - 1 : 0, i1 = maxI + 1 < n ? maxI + 1 : n - 1;
  for (let j = j0; j <= j1; j++) {
    const row = j * n, hasA = j > 0, hasB = j + 1 < n;
    for (let i = i0; i <= i1; i++) {
      const k = row + i, c = gv.getFloat64(k << 3, LITTLE_ENDIAN);
      const hasL = i > 0, hasR = i + 1 < n;
      const left = hasL ? gv.getFloat64((k - 1) << 3, LITTLE_ENDIAN) : 0;
      const right = hasR ? gv.getFloat64((k + 1) << 3, LITTLE_ENDIAN) : 0;
      const above = hasA ? gv.getFloat64((k - n) << 3, LITTLE_ENDIAN) : 0;
      const below = hasB ? gv.getFloat64((k + n) << 3, LITTLE_ENDIAN) : 0;
      const upperLeft = hasL && hasA ? gv.getFloat64((k - n - 1) << 3, LITTLE_ENDIAN) : 0;
      const upperRight = hasR && hasA ? gv.getFloat64((k - n + 1) << 3, LITTLE_ENDIAN) : 0;
      const lowerLeft = hasL && hasB ? gv.getFloat64((k + n - 1) << 3, LITTLE_ENDIAN) : 0;
      const lowerRight = hasR && hasB ? gv.getFloat64((k + n + 1) << 3, LITTLE_ENDIAN) : 0;
      const xx = left - 2 * c + right, zz = above - 2 * c + below;
      const across = Math.max(Math.abs(c - left - above + upperLeft), Math.abs(right - c - upperRight + above),
        Math.abs(below - lowerLeft - c + left), Math.abs(lowerRight - below - right + c));
      rise[k] = (Math.max(0, xx, zz) + across) / r2;
      fall[k] = (Math.max(0, -xx, -zz) + across) / r2;
    }
  }
  return { rise, fall };
}

/**
 * A grid's max pyramid: the grid itself, then each level the most of the 2 x 2 blocks of the one
 * before (the last row or column alone where the side is odd), down to one cell.
 *
 * Args:
 *   grid (Float64Array): n * n values, row by row along z.
 *   n (number): cells per side.
 *
 * Returns:
 *   Float64Array[]: the levels, the grid first.
 */
export function maxPyramid(grid: Float64Array, n: number, bounds?: GridBounds): Float64Array[] {
  const levels = [grid];
  let pv = new DataView(grid.buffer, grid.byteOffset, grid.byteLength);
  let minI = n, maxI = -1, minJ = n, maxJ = -1;
  if (bounds !== undefined) {
    minI = bounds.minI; maxI = bounds.maxI; minJ = bounds.minJ; maxJ = bounds.maxJ;
  } else {
    for (let j = 0; j < n; j++) {
      const row = j * n;
      for (let i = 0; i < n; i++) {
        if (pv.getFloat64((row + i) << 3, LITTLE_ENDIAN) > 0) {
          if (i < minI) minI = i;
          if (i > maxI) maxI = i;
          if (j < minJ) minJ = j;
          maxJ = j;
        }
      }
    }
  }
  for (let side = n; side > 1;) {
    const next = Math.ceil(side / 2), level = new Float64Array(next * next);
    if (minI <= maxI) {
      minI >>= 1; maxI >>= 1; minJ >>= 1; maxJ >>= 1;
      for (let dj = minJ; dj <= maxJ; dj++) {
        const j0 = dj * 2, hasJ1 = j0 + 1 < side, row0 = j0 * side, row1 = row0 + side, dstRow = dj * next;
        for (let di = minI; di <= maxI; di++) {
          const i0 = di * 2, hasI1 = i0 + 1 < side;
          let m = Math.max(0, pv.getFloat64((row0 + i0) << 3, LITTLE_ENDIAN));
          if (hasI1) m = Math.max(m, pv.getFloat64((row0 + i0 + 1) << 3, LITTLE_ENDIAN));
          if (hasJ1) {
            m = Math.max(m, pv.getFloat64((row1 + i0) << 3, LITTLE_ENDIAN));
            if (hasI1) m = Math.max(m, pv.getFloat64((row1 + i0 + 1) << 3, LITTLE_ENDIAN));
          }
          level[dstRow + di] = m;
        }
      }
    }
    levels.push(level);
    side = next; pv = new DataView(level.buffer);
  }
  return levels;
}

/**
 * At least the most of a grid's cells (i, j) with i0 <= i <= i1 and j0 <= j <= j1, from its max
 * pyramid: the blocks of the first level at which the range spans at most two along each axis, so
 * read in at most four values. 0 where the range holds no cell of the grid.
 *
 * Args:
 *   levels (readonly Float64Array[]): from maxPyramid; its values at least 0.
 *   n (number): the grid's cells per side.
 *   i0, j0, i1, j1 (number): the range, clamped to the grid.
 *
 * Returns:
 *   number: the bound.
 */
export function pyramidMax(levels: readonly Float64Array[], n: number, i0: number, j0: number, i1: number, j1: number): number {
  const li = Math.max(0, i0), lj = Math.max(0, j0), hi = Math.min(n - 1, i1), hj = Math.min(n - 1, j1);
  if (li > hi || lj > hj) return 0;
  let level = 0, side = n;
  while ((hi >> level) - (li >> level) > 1 || (hj >> level) - (lj >> level) > 1) { side = Math.ceil(side / 2); level++; }
  const grid = held(levels[level], level, levels.length);
  let most = 0;
  for (let j = lj >> level; j <= hj >> level; j++) for (let i = li >> level; i <= hi >> level; i++) {
    const k = j * side + i;
    most = Math.max(most, held(grid[k], k, grid.length));
  }
  return most;
}
