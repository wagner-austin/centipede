/**
 * The ground the centipede actually touches: the soil plus every low stone it climbs over.
 *
 * Each stone's real top surface is rasterised from its own triangles into a fine height grid, so a
 * foot set on a stone stands on the mesh you see. A second, coarser grid gives the height the body
 * rides at: the stone's top widened by the belly's half-width (so no edge pokes through the
 * underside) and then ramped down at a slope a centipede's body can drape over, so the body tilts up
 * onto a stone and back down rather than stepping. The grids are grid.ts's, which the trees share.
 */
import { NONE, blur, dilate, rasterTop, sample, slopeLimit } from "./grid.js";
import { terrainHeight } from "./terrain.js";
import { held } from "./util.js";

const TOP_RES = 0.02;
const BODY_RES = 0.03;
export const BELLY_HALF_WIDTH = 0.17;   // the belly's half-width, plates included
export const BODY_SLOPE = 0.85;         // steepest the body drapes over a stone (about 40 degrees)
const BLUR = 0.12;                      // how far the ramp's kinks are rounded off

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
 * body field overlaps, so a query looks only at the stones in the bucket under it. The buckets are
 * held by column i, then row j, numbers as they are: a query (the feelers make thousands a step)
 * builds no key. A bucket a removal empties is kept, empty; the world's shift rebuilds them all.
 */
const CELL = 4;
/** A bucket's column and row. */
const cellKey = (i: number, j: number): readonly [number, number] => [i, j];
const NO_STONES: readonly Stone[] = [];

/**
 * Whether stone s's top grid answers any point within r of (x, z) on both axes: sample reads a point
 * from the grid's first cell centre, half a texel in, to short of its last, so each axis's square
 * [c - r, c + r] must meet [origin + TOP_RES / 2, origin + (nT - 1/2) TOP_RES).
 */
function reaches(s: Stone, x: number, z: number, r: number): boolean {
  const lo = TOP_RES / 2, hi = (s.nT - 0.5) * TOP_RES;
  return x + r >= s.tox + lo && x - r < s.tox + hi && z + r >= s.toz + lo && z - r < s.toz + hi;
}

export class StoneField {
  readonly stones: Stone[] = [];
  private readonly cells = new Map<number, Map<number, Stone[]>>();

  private bucketsOf(s: Stone): (readonly [number, number])[] {
    const keys: (readonly [number, number])[] = [];
    for (let i = Math.floor((s.x - s.half) / CELL); i <= Math.floor((s.x + s.half) / CELL); i++) {
      for (let j = Math.floor((s.z - s.half) / CELL); j <= Math.floor((s.z + s.half) / CELL); j++) keys.push(cellKey(i, j));
    }
    return keys;
  }

  private index(s: Stone): void {
    for (const [i, j] of this.bucketsOf(s)) {
      const column = this.cells.get(i) ?? new Map<number, Stone[]>();
      this.cells.set(i, column);
      column.set(j, [...(column.get(j) ?? NO_STONES), s]);
    }
  }

  private unindex(s: Stone): void {
    for (const [i, j] of this.bucketsOf(s)) {
      const list = this.cells.get(i)?.get(j);
      if (list === undefined || !list.includes(s)) throw new RangeError(`STONE_NOT_IN_FIELD: no stone at (${s.x}, ${s.z}) is in this field`);
      list.splice(list.indexOf(s), 1);
    }
  }

  private bucket(i: number, j: number): readonly Stone[] {
    return this.cells.get(i)?.get(j) ?? NO_STONES;
  }

  private near(x: number, z: number): readonly Stone[] {
    return this.bucket(Math.floor(x / CELL), Math.floor(z / CELL));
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
      floored[k] = Math.max(held(shape.ramped[k], k, shape.ramped.length) + y, terrainHeight(box + (i + 0.5) * BODY_RES, boz + (j + 0.5) * BODY_RES));
    }
    const br = Math.round(BLUR / BODY_RES);
    const body = blur(blur(floored, nB, br), nB, br);
    // the top grid holds single floats, each point rounded from its height on the base, so the
    // highest it holds is the shape's peak on the base rounded the same way (rounding keeps order)
    const stone: Stone = { x, z, r, half, peak: Math.fround(shape.peak + y), top, tox, toz, nT, body, box, boz, nB };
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

  /**
   * The highest any stone whose top stands anywhere within r of (x, z) on both axes stands at its
   * peak, or -Infinity where none does: a bound on stoneTop over that square. A stone counts where
   * its top grid answers some point of the square (reaches) and the field would ask it about that
   * point, so each bucket under the square is asked once.
   *
   * Args:
   *   x (number): the square's centre's x.
   *   z (number): its centre's z.
   *   r (number): half its side.
   *
   * Returns:
   *   number: that height.
   */
  peakNear(x: number, z: number, r: number): number {
    const i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    let h = -Infinity;
    for (let i = Math.floor((x - r) / CELL); i <= i1; i++) {
      for (let j = j0; j <= j1; j++) for (const s of this.bucket(i, j)) if (reaches(s, x, z, r)) h = Math.max(h, s.peak);
    }
    return h;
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
