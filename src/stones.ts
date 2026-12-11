/**
 * The ground the centipede actually touches: the soil plus every low stone it climbs over.
 *
 * Each stone's real top surface is rasterised from its own triangles into a fine height grid, so a
 * foot set on a stone stands on the mesh you see. A second, coarser grid gives the height the body
 * rides at: the stone's top widened by the belly's half-width (so no edge pokes through the
 * underside) and then ramped down at a slope a centipede's body can drape over, so the body tilts up
 * onto a stone and back down rather than stepping. The grids are grid.ts's, which the trees share.
 *
 * The body's grid holds how far the stone's ramp stands over the soil, blurred, and the body rides the
 * soil plus the most any stone adds there, read by a quadratic B-spline so its slope runs on
 * continuously between cell centres. The grid reaches far enough that the ramp has come down to the
 * soil before its edge, so a stone adds nothing at the edge and the body field is continuous across
 * it, and no steeper anywhere than BODY_FIELD_SLOPE: a surface the body's nearest-point query can
 * follow (board task 389b1076). Read bilinearly, as it was, its slope turned at once at every row and
 * column of the 0.03 cells, and a point 0.34 off it had no point where the normal, read across 0.01,
 * passed through it at its nearest: the nearest lay up to 2e-3 aside, and some 5e-5 nearer.
 */
import { NONE, blur, dilate, maxPyramid, pyramidMax, rasterTop, sample, slopeLimit, spline, splineBends, type FieldSlope, type GridBounds } from "./grid.js";
import type { HeightParts } from "./height-parts.js";
import type * as THREE from "three";
import { castGrid, newGridHit, type GridHit } from "./grid-cast.js";
import { gridClearsTube } from "./grid-clearance.js";
import { TERRAIN_BEND, TERRAIN_SLOPE, terrainClears, terrainHeight, terrainRise } from "./terrain.js";
import { held } from "./util.js";

const TOP_RES = 0.02;
const BODY_RES = 0.03;
export const BELLY_HALF_WIDTH = 0.17;   // the belly's half-width, plates included
export const BODY_SLOPE = 0.85;         // steepest the body drapes over a stone (about 40 degrees)
const BLUR = 0.12;                      // how far the ramp's kinks are rounded off
/** The blur's half-width in body cells: each of its box means spans 2 BLUR_CELLS + 1 cells. */
const BLUR_CELLS = Math.round(BLUR / BODY_RES);
/** How many body cells the stone's top is widened by: the belly and the blur's reach. */
const WIDEN_CELLS = Math.ceil((BELLY_HALF_WIDTH + BLUR) / BODY_RES);
/**
 * The mean squared distance from a point of the cells its body height is made of: along each axis two
 * box means of 2 BLUR_CELLS + 1 cells, ((2 BLUR_CELLS + 1)^2 - 1) / 12 square cells each, and the
 * spline's blend of the cell centres round it, a quarter of one; over both axes.
 */
const SPREAD = 2 * (2 * (((2 * BLUR_CELLS + 1) ** 2 - 1) / 12) + 0.25) * BODY_RES ** 2;
/**
 * What a stone's height over the soil is raised by before it is blurred, so the body is never under
 * the stone's top: the weights a body height is made of have their mean at the point, so the soil
 * they average stands at most half TERRAIN_BEND times SPREAD over the soil at the point. Some 1.5 mm.
 */
const LIFT = 0.5 * TERRAIN_BEND * SPREAD;
/**
 * The body field's steepest slope: the soil's, plus a stone's blurred height over it. Neighbouring
 * cells of that height differ by at most (BODY_SLOPE + TERRAIN_SLOPE) of a cell (the ramp falls at
 * BODY_SLOPE, the soil under it rises at TERRAIN_SLOPE, and a box mean keeps any such bound), so its
 * spline is at most that steep along each axis and sqrt 2 times it along any line. Some 1.546.
 */
export const BODY_FIELD_SLOPE = TERRAIN_SLOPE + Math.SQRT2 * (BODY_SLOPE + TERRAIN_SLOPE);

/** A stone shape's own grids, worked out once and reused by every stone of the shape. */
export interface StoneShape {
  readonly r: number;
  readonly half: number;
  readonly nT: number;
  readonly nB: number;
  readonly top: Float32Array;
  readonly ramped: Float64Array;
  readonly rowMax: Float64Array;
  readonly peak: number;
}

/**
 * A stone shape's grids from its triangles (centred on the origin with the base at y = 0): the fine
 * top surface, and the body field before it meets the soil (widened by the belly plus the blur's
 * reach, so the rounded field still clears the stone's top, then ramped down at the drape slope).
 *
 * The body grid reaches past the footprint until the ramp, falling at BODY_SLOPE from the stone's
 * highest corner, has come down under soil that may rise toward the edge at TERRAIN_SLOPE from a base
 * at or under the soil at the centre (StoneField.add refuses one over it), and then far enough again
 * that the blur carries none of the stone to the grid's outer cells.
 *
 * Args:
 *   tris (Float32Array): 9 floats per triangle.
 *   r (number): the footprint radius: no corner lies farther from the origin across the ground.
 *
 * Returns:
 *   StoneShape: the grids.
 */
export function stoneShape(tris: Float32Array, r: number): StoneShape {
  let highest = NONE;
  for (let k = 0; k < tris.length / 3; k++) { const t = k * 3 + 1; highest = Math.max(highest, held(tris[t], t, tris.length)); }
  // a body cell is raised from a triangle when its centre is within half a cell's diagonal of the
  // footprint, and widening carries that up to WIDEN_CELLS cells' diagonals farther
  const reach = r + (WIDEN_CELLS + 0.5) * BODY_RES * Math.SQRT2;
  // from `clear` out the ramp, at most highest - BODY_SLOPE (d - reach) at d from the centre, with
  // the lift, is under the soil, at least the base less TERRAIN_SLOPE d
  const clear = (highest + BODY_SLOPE * reach + LIFT) / (BODY_SLOPE - TERRAIN_SLOPE);
  // two blurs carry a cell's height 2 BLUR_CELLS cells along each axis: the outer cell centres are
  // that far and half a cell more inside the grid's edge
  const half = clear + (2 * BLUR_CELLS + 0.5) * BODY_RES;
  const nT = Math.ceil((2 * r + 0.1) / TOP_RES), nB = Math.ceil((2 * half) / BODY_RES);
  const top = rasterTop(tris, -r - 0.05, -r - 0.05, nT, TOP_RES);
  const widened = dilate(rasterTop(tris, -half, -half, nB, BODY_RES), nB, WIDEN_CELLS);
  // ramped in doubles, so neighbours differ by at most BODY_SLOPE of their distance, as
  // BODY_FIELD_SLOPE takes them to, to within a double's rounding
  const ramped = slopeLimit(Float64Array.from(widened), nB, BODY_RES, BODY_SLOPE);
  const rowMax = new Float64Array(nB);
  for (let j = 0; j < nB; j++) {
    let m = -Infinity;
    const row = j * nB;
    for (let i = 0; i < nB; i++) {
      const v = held(ramped[row + i], row + i, ramped.length);
      if (v > m) m = v;
    }
    rowMax[j] = m;
  }
  let peak = NONE;
  for (const v of top) peak = Math.max(peak, v);
  return { r, half, nT, nB, top, ramped, rowMax, peak };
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
  /** How far the stone stands over the soil at each body cell centre, blurred: 0 by the grid's edge. */
  readonly body: Float64Array;
  /** Max pyramid of body, for O(1) disc support queries in within. */
  readonly bodies: readonly Float64Array[];
  /** How fast the body grid's spline curves up and down near each of its cells (splineBends), each as a max pyramid. */
  readonly rises: readonly Float64Array[];
  readonly falls: readonly Float64Array[];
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

/**
 * Whether stone s's top grid answers any point within r of (x, z) on both axes: sample reads a point
 * from the grid's first cell centre, half a texel in, to short of its last, so each axis's square
 * [c - r, c + r] must meet [origin + TOP_RES / 2, origin + (nT - 1/2) TOP_RES).
 */
function reaches(s: Stone, x: number, z: number, r: number): boolean {
  const lo = TOP_RES / 2, hi = (s.nT - 0.5) * TOP_RES;
  return x + r >= s.tox + lo && x - r < s.tox + hi && z + r >= s.toz + lo && z - r < s.toz + hi;
}

/** The soil at (x, z) with `over` and its slope (sx, sz) added, and the soil's exact slope (terrainRise), into out. */
function onSoil(x: number, z: number, over: number, sx: number, sz: number, out: FieldSlope): FieldSlope {
  out.y = terrainHeight(x, z) + over;
  out.sx = terrainRise(x, z, 1, 0) + sx;
  out.sz = terrainRise(x, z, 0, 1) + sz;
  return out;
}
const NO_STONES: readonly Stone[] = [];

/**
 * A stone spline's bound within r of (x, z), from one of its bends' pyramids: the most over the
 * cells round every centre nearest a point within r, a point's nearest centre being the rounding of
 * its offset in cells and its bound the 3 x 3 cells round that (splineBends, pyramidMax).
 */
function bentWithin(stone: Stone, levels: readonly Float64Array[], x: number, z: number, r: number): number {
  const cell = (v: number, o: number): number => Math.round((v - o) / BODY_RES - 0.5);
  return pyramidMax(levels, stone.nB, cell(x - r, stone.box) - 1, cell(z - r, stone.boz) - 1, cell(x + r, stone.box) + 1, cell(z + r, stone.boz) + 1);
}

/** A ray's first entry into a stone (StoneField.castTop): a GridHit, and the stone. */
export interface StoneHit extends GridHit {
  stone: Stone | null;
}

/** A StoneHit with nothing found yet. */
export const newStoneHit = (): StoneHit => ({ ...newGridHit(), stone: null });

export class StoneField implements HeightParts<Stone> {
  readonly stones: Stone[] = [];
  private readonly cells = new Map<number, Map<number, Stone[]>>();
  /**
   * The bucket read last and its stones. Putting a stone in a bucket makes that bucket a new list
   * (index), so it sets i to NaN, which equals no bucket's; taking one out edits the bucket's own
   * list, the one kept here.
   */
  private readonly lastBucket: { i: number; j: number; stones: readonly Stone[] } = { i: NaN, j: NaN, stones: NO_STONES };
  private readonly one = newGridHit();
  /** One stone's spline reading, and the field's for body(). */
  private readonly stoneSlope: FieldSlope = { y: 0, sx: 0, sz: 0 };
  private readonly slope: FieldSlope = { y: 0, sx: 0, sz: 0 };
  /** Reused bucket-deduplication set for multi-bucket segment queries. */
  private readonly crossedSet = new Set<Stone>();
  /** Highest peak among all stones currently in this field, for O(1) elevated-segment skips. */
  private maxPeak = -Infinity;

  /** Every bucket the stone's body grid's square overlaps: the field it adds lies within that square (spline). */
  private bucketsOf(s: Stone): (readonly [number, number])[] {
    const keys: (readonly [number, number])[] = [], side = s.nB * BODY_RES;
    for (let i = Math.floor(s.box / CELL); i <= Math.floor((s.box + side) / CELL); i++) {
      for (let j = Math.floor(s.boz / CELL); j <= Math.floor((s.boz + side) / CELL); j++) keys.push(cellKey(i, j));
    }
    return keys;
  }

  private index(s: Stone): void {
    this.lastBucket.i = NaN;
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

  /**
   * A bucket's stones. The bucket asked for last is kept until a stone is put in any (lastBucket): a
   * body's points are asked in turn, thousands a frame, each beside the last, so most lie in the
   * bucket just read and cost no lookup (board task 106f2db8).
   */
  private bucket(i: number, j: number): readonly Stone[] {
    const last = this.lastBucket;
    if (i !== last.i || j !== last.j) {
      last.i = i;
      last.j = j;
      last.stones = this.cells.get(i)?.get(j) ?? NO_STONES;
    }
    return last.stones;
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
    if (s.peak >= this.maxPeak) {
      let best = -Infinity;
      for (const other of this.stones) if (other.peak > best) best = other.peak;
      this.maxPeak = best;
    }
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
   * Add a stone of a shape with its centre at (x, z) and its base at height y. Only how far it stands
   * over the soil under it is worked out here; the shape's own grids are reused.
   *
   * Args:
   *   shape (StoneShape): from stoneShape.
   *   x (number): its centre's x.
   *   y (number): its base's height, at or under the soil at its centre.
   *   z (number): its centre's z.
   *
   * Returns:
   *   Stone: its record, for remove.
   *
   * Raises:
   *   RangeError: STONE_BASE_ABOVE_SOIL for a base over the soil at the centre, from which the shape's
   *     ramp is not known to come down to the soil by its grid's edge.
   */
  add(shape: StoneShape, x: number, y: number, z: number): Stone {
    const soil = terrainHeight(x, z);
    if (y > soil) throw new RangeError(`STONE_BASE_ABOVE_SOIL: a stone at (${x}, ${z}) on a base at ${y}, above the soil's ${soil} there`);
    const { r, half, nT, nB } = shape;
    const tox = x - r - 0.05, toz = z - r - 0.05;
    const box = x - half, boz = z - half;
    const top = shape.top.map(v => (v > NONE ? v + y : NONE));
    // how far the ramp, lifted, stands over the soil at each cell centre; nothing where it is under
    const over = new Float64Array(nB * nB), baseLift = y + LIFT, ramped = shape.ramped, rampedLen = ramped.length, rowMax = shape.rowMax;
    let minI = nB, maxI = -1, minJ = nB, maxJ = -1;
    for (let j = 0; j < nB; j++) {
      const rowPeak = held(rowMax[j], j, nB) + baseLift;
      if (rowPeak <= -0.255) continue;
      const pz = boz + (j + 0.5) * BODY_RES, dz = Math.abs(pz - z), row = j * nB;
      for (let i = 0; i < nB; i++) {
        const k = row + i, topVal = held(ramped[k], k, rampedLen) + baseLift;
        if (topVal <= -0.255) continue;
        const px = box + (i + 0.5) * BODY_RES;
        if (topVal <= soil - TERRAIN_SLOPE * (Math.abs(px - x) + dz)) continue;
        const h = topVal - terrainHeight(px, pz);
        if (h > 0) {
          over[k] = h;
          if (i < minI) minI = i;
          if (i > maxI) maxI = i;
          if (j < minJ) minJ = j;
          maxJ = j;
        }
      }
    }
    const grow = (b: GridBounds, pad: number): GridBounds => (b.minI > b.maxI
      ? b
      : {
          minI: Math.max(0, b.minI - pad), maxI: Math.min(nB - 1, b.maxI + pad),
          minJ: Math.max(0, b.minJ - pad), maxJ: Math.min(nB - 1, b.maxJ + pad),
        });
    const b0: GridBounds = { minI, maxI, minJ, maxJ };
    const b1 = grow(b0, BLUR_CELLS), b2 = grow(b1, BLUR_CELLS), b3 = grow(b2, 1);
    const body = blur(blur(over, nB, BLUR_CELLS, b0), nB, BLUR_CELLS, b1);
    const bodies = maxPyramid(body, nB, b2);
    const bends = splineBends(body, nB, BODY_RES, b2), rises = maxPyramid(bends.rise, nB, b3), falls = maxPyramid(bends.fall, nB, b3);
    // the top grid holds single floats, each point rounded from its height on the base, so the
    // highest it holds is the shape's peak on the base rounded the same way (rounding keeps order)
    const peak = Math.fround(shape.peak + y);
    const stone: Stone = { x, z, r, half, peak, top, tox, toz, nT, body, bodies, rises, falls, box, boz, nB };
    this.stones.push(stone);
    if (peak > this.maxPeak) this.maxPeak = peak;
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

  /**
   * Continuous segment clearance: certified vertical gap over analytic soil and a square tube of
   * half-width/height gap over every stone's bilinear grid. The tube contains the circular article;
   * cell closures include raised sides. Each stone's peak skips its detailed grid query only when
   * the whole segment is above it. Equality is clear; the base is included.
   */
  clears(p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
    if (!terrainClears(p, d, len, gap)) return false;
    const low = Math.min(p.y, p.y + d.y * len);
    if (low >= this.maxPeak + gap) return true;
    for (const s of this.crossed(p.x, p.z, p.x + d.x * len, p.z + d.z * len, gap)) {
      if (low >= s.peak + gap) continue;
      if (!gridClearsTube({ heights: s.top, ox: s.tox, oz: s.toz, n: s.nT, res: TOP_RES }, p, d, len, gap)) return false;
    }
    return true;
  }

  /** Every stone listed in the buckets of an expanded segment box, once in field order without allocating per query. */
  private crossed(x: number, z: number, ex: number, ez: number, margin: number): Iterable<Stone> {
    const i0 = Math.floor((Math.min(x, ex) - margin) / CELL), i1 = Math.floor((Math.max(x, ex) + margin) / CELL);
    const j0 = Math.floor((Math.min(z, ez) - margin) / CELL), j1 = Math.floor((Math.max(z, ez) + margin) / CELL);
    if (i0 === i1 && j0 === j1) return this.bucket(i0, j0);
    const near = this.crossedSet;
    near.clear();
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const s of this.bucket(i, j)) near.add(s);
      }
    }
    return near;
  }

  /** What the body rides on at (x, z): bodyAt's height. */
  body(x: number, z: number): number { return this.bodyAt(x, z, this.slope).y; }

  /**
   * What the body rides on at (x, z), with its slope: the soil, and over it the most any stone stands
   * there, read from its grid by the quadratic B-spline (spline); never lower than the surface.
   * Continuous everywhere, a stone adding nothing at its grid's edge, and no steeper than
   * BODY_FIELD_SLOPE; its slope continuous too over each stone's grid and the soil, so the body's
   * nearest-point query finds the field's nearest points where its normal passes through the point
   * (Surface.nearest). Where two stones' grids overlap, the higher stands, and the slope turns at once
   * where they cross.
   *
   * Args:
   *   x, z (number): where it is read.
   *   out (FieldSlope): written and returned: the height, and the soil's exact slope (terrainRise)
   *     plus the highest stone's.
   *
   * Returns:
   *   FieldSlope: out.
   */
  bodyAt(x: number, z: number, out: FieldSlope): FieldSlope {
    let over = 0, sx = 0, sz = 0;
    for (const s of this.near(x, z)) {
      // a stone's grid adds nothing off its centres
      spline(s.body, s.box, s.boz, s.nB, BODY_RES, x, z, this.stoneSlope);
      if (this.stoneSlope.y > over) { over = this.stoneSlope.y; sx = this.stoneSlope.sx; sz = this.stoneSlope.sz; }
    }
    return onSoil(x, z, over, sx, sz, out);
  }

  /**
   * One part of what the body rides on at (x, z), with its slope: the soil with one stone's field over
   * it, or the soil alone. The body field is the highest of its parts everywhere, so the solid under
   * it is theirs together, and each part's slope runs on continuously everywhere, with no crease where
   * two stones' fields cross.
   *
   * Args:
   *   stone (Stone | null): the stone, or null for the soil alone.
   *   x, z (number): where it is read.
   *   out (FieldSlope): written and returned.
   *
   * Returns:
   *   FieldSlope: out.
   */
  partAt(stone: Stone | null, x: number, z: number, out: FieldSlope): FieldSlope {
    if (stone === null) return onSoil(x, z, 0, 0, 0, out);
    const s = spline(stone.body, stone.box, stone.boz, stone.nB, BODY_RES, x, z, this.stoneSlope);
    return onSoil(x, z, s.y, s.sx, s.sz, out);
  }

  /**
   * The fastest a part curves up along any line, for each unit across the ground, within r of (x, z)
   * in plan: the soil's TERRAIN_BEND, and for a stone's part its spline's rise too (bentWithin).
   *
   * Args:
   *   stone (Stone | null): the stone, or null for the soil alone.
   *   x, z (number): the plan point.
   *   r (number): how far round it.
   *
   * Returns:
   *   number: the bound.
   */
  riseWithin(stone: Stone | null, x: number, z: number, r: number): number {
    return stone === null ? TERRAIN_BEND : TERRAIN_BEND + bentWithin(stone, stone.rises, x, z, r);
  }

  /** The fastest a part curves down along any line within r of (x, z) in plan, as riseWithin its rise. */
  fallWithin(stone: Stone | null, x: number, z: number, r: number): number {
    return stone === null ? TERRAIN_BEND : TERRAIN_BEND + bentWithin(stone, stone.falls, x, z, r);
  }

  /**
   * Every stone that may add body height within r of (x, z) in plan, the point's own included where
   * r is 0, into out, each once in bucket order. A grid outside the disc adds nothing. Nor does a
   * spline whose nonnegative coefficients are all zero over every cell that can contribute to the
   * disc (bentWithin on s.bodies). Omitting such duplicate terrain parts lets the shared nearest
   * search certify a smooth surface without mistaking a zero contribution for another face (board
   * task 8323859c).
   *
   * Returns:
   *   Stone[]: out, emptied first.
   */
  within(x: number, z: number, r: number, out: Stone[]): Stone[] {
    out.length = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (const s of this.bucket(i, j)) {
          const side = s.nB * BODY_RES, dx = Math.max(0, s.box - x, x - s.box - side), dz = Math.max(0, s.boz - z, z - s.boz - side);
          if (Math.hypot(dx, dz) > r || out.includes(s)) continue;
          if (bentWithin(s, s.bodies, x, z, r) > 0) out.push(s);
        }
      }
    }
    return out;
  }

  /**
   * Where a ray first enters a stone, through its top or the upright side where its top ends, of
   * every stone listed in a bucket the ray crosses; stones exactly as near in the field's order.
   *
   * Args:
   *   ray (THREE.Ray): the ray, starting outside every stone; t counts its direction's length.
   *   far (number): how far along it to look, in t.
   *   hit (StoneHit): written and returned; t stays Infinity and stone null when it enters none.
   *
   * Returns:
   *   StoneHit: hit.
   */
  castTop(ray: THREE.Ray, far: number, hit: StoneHit): StoneHit {
    hit.t = Infinity;
    hit.stone = null;
    const o = ray.origin, dy = ray.direction.y;
    if ((dy < 0 ? o.y + dy * far : o.y) > this.maxPeak) return hit;
    const ex = o.x + ray.direction.x * far, ez = o.z + ray.direction.z * far;
    // every stone listed in a bucket the ray's plan box covers, each once however many it spans
    for (const s of this.crossed(o.x, o.z, ex, ez, 0)) {
      castGrid({ heights: s.top, ox: s.tox, oz: s.toz, n: s.nT, res: TOP_RES }, ray, far, this.one);
      if (this.one.t < hit.t) { hit.t = this.one.t; hit.nx = this.one.nx; hit.ny = this.one.ny; hit.nz = this.one.nz; hit.stone = s; }
    }
    return hit;
  }

  /** The stone whose top is under (x, z), or null. */
  stoneAt(x: number, z: number): Stone | null {
    for (const s of this.near(x, z)) if (sample(s.top, s.tox, s.toz, s.nT, TOP_RES, x, z) > NONE) return s;
    return null;
  }
}
