/**
 * The ground the centipede actually touches: the soil plus every low stone it climbs over.
 *
 * Each stone's real top surface is rasterised from its own triangles into a fine height grid, so a
 * foot set on a stone stands on the mesh you see. A second, coarser grid gives the height the body
 * rides at: the stone's top widened by the belly's half-width (so no edge pokes through the
 * underside) and then ramped down at a slope a centipede's body can drape over, so the body tilts up
 * onto a stone and back down rather than stepping.
 */
import { terrainHeight } from "./terrain.js";
import { at } from "./util.js";

const TOP_RES = 0.02;
const BODY_RES = 0.03;
export const BELLY_HALF_WIDTH = 0.17;   // the belly's half-width, plates included
export const BODY_SLOPE = 0.85;         // steepest the body drapes over a stone (about 40 degrees)
const BLUR = 0.12;                      // how far the ramp's kinks are rounded off
const NONE = -1e9;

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
  for (let t = 0; t < tris.length; t += 9) {
    const ax = at(tris, t), ay = at(tris, t + 1), az = at(tris, t + 2);
    const bx = at(tris, t + 3), by = at(tris, t + 4), bz = at(tris, t + 5);
    const cx = at(tris, t + 6), cy = at(tris, t + 7), cz = at(tris, t + 8);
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
        const y = l1 * ay + l2 * by + l3 * cy, k = j * n + i;
        out[k] = Math.max(at(out, k), y);
      }
    }
  }
  return out;
}

/** A square max filter of half-width r cells over an n x n grid, as two separable passes. */
export function dilate(src: Float32Array, n: number, r: number): Float32Array {
  // the highest of the cells within r of `centre` along one line, cell(m) reading its m-th cell
  const most = (centre: number, cell: (m: number) => number): number => {
    let m = NONE;
    for (let k = Math.max(0, centre - r); k <= Math.min(n - 1, centre + r); k++) m = Math.max(m, cell(k));
    return m;
  };
  const rows = Float32Array.from({ length: n * n }, (_, k) => most(k % n, i => at(src, k - k % n + i)));
  return Float32Array.from({ length: n * n }, (_, k) => most(Math.floor(k / n), j => at(rows, j * n + k % n)));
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
  const lift = (k: number, from: number, drop: number): void => { h[k] = Math.max(at(h, k), at(h, from) - drop); };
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
      let s = 0;
      for (let k = 0; k <= Math.min(n - 1, r); k++) s += at(src, idx(line, k));
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - r), hi = Math.min(n - 1, i + r);
        dst[idx(line, i)] = s / (hi - lo + 1);
        if (i + r + 1 < n) s += at(src, idx(line, i + r + 1));
        if (i - r >= 0) s -= at(src, idx(line, i - r));
      }
    }
  };
  pass(h, tmp, (j, i) => j * n + i);
  pass(tmp, out, (i, j) => j * n + i);
  return out;
}

/**
 * Bilinear over a grid of cell-centred samples; where some corners are empty (the stone's rim), the
 * highest filled corner, so a foot near the edge stands on the stone rather than in it.
 *
 * Returns:
 *   number: the height, or NONE off the grid or where all four corners are empty.
 */
export function sample(grid: Float32Array, ox: number, oz: number, n: number, res: number, x: number, z: number): number {
  const fx = (x - ox) / res - 0.5, fz = (z - oz) / res - 0.5;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return NONE;
  const tx = fx - i, tz = fz - j, k = j * n + i;
  const a = at(grid, k), b = at(grid, k + 1), c = at(grid, k + n), d = at(grid, k + n + 1);
  if (a > NONE && b > NONE && c > NONE && d > NONE) {
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  return Math.max(a, b, c, d);
}

/** A stone shape's own grids, worked out once and reused by every stone of the shape. */
export interface StoneShape {
  readonly r: number;
  readonly half: number;
  readonly nT: number;
  readonly nB: number;
  readonly top: Float32Array;
  readonly ramped: Float32Array;
  readonly peak: number;
}

/**
 * A stone shape's grids from its triangles (centred on the origin with the base at y = 0): the fine
 * top surface, and the body field before it meets the soil (widened by the belly plus the blur's
 * reach, so the rounded field still clears the stone's top, then ramped down at the drape slope).
 *
 * Args:
 *   tris (Float32Array): 9 floats per triangle.
 *   r (number): the footprint radius.
 *   height (number): the stone's top.
 *
 * Returns:
 *   StoneShape: the grids.
 */
export function stoneShape(tris: Float32Array, r: number, height: number): StoneShape {
  const margin = BELLY_HALF_WIDTH + 3 * BLUR + (height + 0.2) / BODY_SLOPE + 0.1;
  const half = r + margin;
  const nT = Math.ceil((2 * r + 0.1) / TOP_RES), nB = Math.ceil((2 * half) / BODY_RES);
  const top = rasterTop(tris, -r - 0.05, -r - 0.05, nT, TOP_RES);
  const widened = dilate(rasterTop(tris, -half, -half, nB, BODY_RES), nB, Math.ceil((BELLY_HALF_WIDTH + BLUR) / BODY_RES));
  const ramped = slopeLimit(widened, nB, BODY_RES, BODY_SLOPE);
  let peak = NONE;
  for (const v of top) peak = Math.max(peak, v);
  return { r, half, nT, nB, top, ramped, peak };
}

/** A stone placed in the field. */
export interface Stone {
  x: number;
  z: number;
  readonly r: number;
  readonly half: number;
  readonly peak: number;
  readonly top: Float32Array;
  tox: number;
  toz: number;
  readonly nT: number;
  readonly body: Float32Array;
  box: number;
  boz: number;
  readonly nB: number;
}

/**
 * Stones are found through a grid of CELL-sized buckets: each stone is listed in every bucket its
 * body field overlaps, so a query looks only at the stones in the bucket under it.
 */
const CELL = 4;
const cellKey = (i: number, j: number): string => `${i}:${j}`;
const NO_STONES: readonly Stone[] = [];

export class StoneField {
  readonly stones: Stone[] = [];
  private readonly cells = new Map<string, Stone[]>();

  private bucketsOf(s: Stone): string[] {
    const keys: string[] = [];
    for (let i = Math.floor((s.x - s.half) / CELL); i <= Math.floor((s.x + s.half) / CELL); i++) {
      for (let j = Math.floor((s.z - s.half) / CELL); j <= Math.floor((s.z + s.half) / CELL); j++) keys.push(cellKey(i, j));
    }
    return keys;
  }

  private index(s: Stone): void {
    for (const key of this.bucketsOf(s)) {
      const list = this.cells.get(key);
      if (list) list.push(s); else this.cells.set(key, [s]);
    }
  }

  private unindex(s: Stone): void {
    for (const key of this.bucketsOf(s)) {
      const list = this.cells.get(key);
      if (list === undefined || !list.includes(s)) throw new RangeError(`STONE_NOT_IN_FIELD: no stone at (${s.x}, ${s.z}) is in this field`);
      list.splice(list.indexOf(s), 1);
      if (list.length === 0) this.cells.delete(key);
    }
  }

  private near(x: number, z: number): readonly Stone[] {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NO_STONES;
  }

  /**
   * Take a stone out of the field.
   *
   * Raises:
   *   RangeError: STONE_NOT_IN_FIELD when the stone is not in it (never added, or removed already).
   */
  remove(s: Stone): void {
    this.unindex(s);
    this.stones.splice(this.stones.indexOf(s), 1);
  }

  /** Move every stone by (dx, dz): the world wrapped round under the centipede. */
  shift(dx: number, dz: number): void {
    this.cells.clear();
    for (const s of this.stones) {
      s.x += dx; s.z += dz; s.tox += dx; s.toz += dz; s.box += dx; s.boz += dz;
      this.index(s);
    }
  }

  /**
   * Add a stone of a shape with its centre at (x, z) and its base at height y. Only the blend into
   * the soil under it is worked out here; the shape's own grids are reused.
   *
   * Args:
   *   shape (StoneShape): from stoneShape.
   *   x (number): its centre's x.
   *   y (number): its base's height.
   *   z (number): its centre's z.
   *
   * Returns:
   *   Stone: its record, for remove.
   */
  add(shape: StoneShape, x: number, y: number, z: number): Stone {
    const { r, half, nT, nB } = shape;
    const tox = x - r - 0.05, toz = z - r - 0.05;
    const box = x - half, boz = z - half;
    const top = shape.top.map(v => (v > NONE ? v + y : NONE));
    const floored = new Float32Array(nB * nB);
    for (let j = 0; j < nB; j++) for (let i = 0; i < nB; i++) {
      // never blur toward the "nothing here" value: soil height is the floor the ramp blends into (a
      // cell with no ramp, NONE, stays far below any soil when raised by the base height)
      const k = j * nB + i;
      floored[k] = Math.max(at(shape.ramped, k) + y, terrainHeight(box + (i + 0.5) * BODY_RES, boz + (j + 0.5) * BODY_RES));
    }
    const br = Math.round(BLUR / BODY_RES);
    const body = blur(blur(floored, nB, br), nB, br);
    const stone: Stone = { x, z, r, half, peak: shape.peak + y, top, tox, toz, nT, body, box, boz, nB };
    this.stones.push(stone);
    this.index(stone);
    return stone;
  }

  /**
   * The height of the stones alone at (x, z), or -Infinity where there is none. A stone's grids are
   * empty off their own squares (sample answers NONE there), so every stone in the bucket is asked.
   */
  stoneTop(x: number, z: number): number {
    let h = NONE;
    for (const s of this.near(x, z)) h = Math.max(h, sample(s.top, s.tox, s.toz, s.nT, TOP_RES, x, z));
    return h > NONE ? h : -Infinity;
  }

  /** What a foot stands on at (x, z). */
  surface(x: number, z: number): number { return Math.max(terrainHeight(x, z), this.stoneTop(x, z)); }

  /** What the body rides on at (x, z): never lower than the surface, smoothed over stones. */
  body(x: number, z: number): number {
    let h = terrainHeight(x, z);
    for (const s of this.near(x, z)) h = Math.max(h, sample(s.body, s.box, s.boz, s.nB, BODY_RES, x, z));
    return h;
  }

  /** The stone whose top is under (x, z), or null. */
  stoneAt(x: number, z: number): Stone | null {
    for (const s of this.near(x, z)) if (sample(s.top, s.tox, s.toz, s.nT, TOP_RES, x, z) > NONE) return s;
    return null;
  }
}
