/**
 * Where a ray first enters the solid under one of grid.ts's height grids, exactly, as the feet are
 * set down on a stone (board task 389b1076, decision ba8de017 (B)). The solid is everything under
 * the surface sample() reads: over a cell whose four corners are filled, their bilinear blend; over
 * one with some empty, the highest filled corner, flat; nothing over a cell whose corners are all
 * empty, or off the grid. Where two cells' surfaces meet at different heights, or a filled cell meets
 * an empty one, the solid ends in an upright side, and a ray can enter there.
 *
 * The ray is walked cell by cell across the grid in the order it crosses them, and in each the first
 * entry is solved in closed form: along a ray, a bilinear blend is a quadratic in the distance, and a
 * flat cell a constant.
 */
import type * as THREE from "three";
import { NONE, newGridCell, readGridCell } from "./grid.js";

/** The first entry of a ray into a grid's solid (castGrid). */
export interface GridHit {
  /** How far along the ray, in units of its direction's length; Infinity when it enters nowhere. */
  t: number;
  /** The unit way out of the solid there: up through its top, or out of the side it entered by. */
  nx: number; ny: number; nz: number;
}

/** A GridHit with nothing found yet. */
export const newGridHit = (): GridHit => ({ t: Infinity, nx: NaN, ny: NaN, nz: NaN });

/** A grid of cell-centred heights: n x n samples res apart, the first centre at (ox + res / 2, oz + res / 2). */
export interface Grid {
  readonly heights: Float32Array | Float64Array;
  readonly ox: number;
  readonly oz: number;
  readonly n: number;
  readonly res: number;
}

/**
 * The least root in [lo, hi] of c0 + c1 s + c2 s^2, or Infinity: c0 >= 0 at s = 0, the ray over the
 * surface where the cell is entered.
 */
function firstRoot(c0: number, c1: number, c2: number, hi: number): number {
  if (c0 <= 0) return 0;
  if (c2 === 0) {
    const s = -c0 / c1;
    return c1 < 0 && s <= hi ? s : Infinity;
  }
  const disc = c1 * c1 - 4 * c2 * c0;
  if (disc < 0) return Infinity;
  // the two roots, each by the form that does not cancel
  const q = -0.5 * (c1 + (c1 < 0 ? -1 : 1) * Math.sqrt(disc));
  const r1 = q / c2, r2 = c0 / q;
  let best = Infinity;
  for (const s of [r1, r2]) if (s >= 0 && s <= hi && s < best) best = s;
  return best;
}

/**
 * Where the ray first enters the grid's solid, and the way out there.
 *
 * Args:
 *   g (Grid): the grid.
 *   ray (THREE.Ray): the ray, starting over the solid or on it; t counts its direction's length.
 *   far (number): how far along it to look, in t.
 *   hit (GridHit): written and returned; t stays Infinity when the ray enters nowhere within far.
 *
 * Returns:
 *   GridHit: hit.
 */
export function castGrid(g: Grid, ray: THREE.Ray, far: number, hit: GridHit): GridHit {
  hit.t = Infinity;
  const { heights, n, res } = g, o = ray.origin, dir = ray.direction;
  // the ray in cell coordinates: fx counts cells from the first centre
  const fx0 = (o.x - g.ox) / res - 0.5, fz0 = (o.z - g.oz) / res - 0.5, gx = dir.x / res, gz = dir.z / res;
  // the stretch of the ray over the grid's cells, fx and fz in [0, n - 1], by slabs; the axis it
  // enters across last is the side it may enter the solid by there
  let t0 = 0, t1 = far, enterAxis = -1;
  for (const [f0, gf, axis] of [[fx0, gx, 0], [fz0, gz, 2]] as const) {
    if (gf === 0) {
      if (f0 < 0 || f0 >= n - 1) return hit;
      continue;
    }
    const a = (0 - f0) / gf, b = (n - 1 - f0) / gf, lo = Math.min(a, b), hi = Math.max(a, b);
    if (lo > t0) { t0 = lo; enterAxis = axis; }
    t1 = Math.min(t1, hi);
  }
  if (t0 > t1) return hit;
  // the cell the stretch starts in; at the grid's far sides, the last cell, which that side bounds
  const cell = (f: number): number => Math.max(0, Math.min(n - 2, Math.floor(f)));
  let i = cell(fx0 + gx * t0), j = cell(fz0 + gz * t0);
  const si = Math.sign(gx), sj = Math.sign(gz);
  let ta = t0;
  // the side crossed into the current cell: the grid's own, or the one the last step went over
  let side = enterAxis;
  for (;;) {
    const nextI = gx > 0 ? (i + 1 - fx0) / gx : gx < 0 ? (i - fx0) / gx : Infinity;
    const nextJ = gz > 0 ? (j + 1 - fz0) / gz : gz < 0 ? (j - fz0) / gz : Infinity;
    const tb = Math.min(nextI, nextJ, t1);
    const { a, b, c, d, full, top: flat } = readGridCell(heights, n, i, j, _cell);
    if (full || flat > NONE) {
      // the cell's surface along the ray from ta: h0 + h1 s + h2 s^2, s = t - ta
      const u0 = fx0 + gx * ta - i, w0 = fz0 + gz * ta - j;
      const A = full ? a : flat, B = full ? b - a : 0, C = full ? c - a : 0, D = full ? a - b - c + d : 0;
      const h0 = A + B * u0 + C * w0 + D * u0 * w0, h1 = B * gx + C * gz + D * (u0 * gz + w0 * gx), h2 = D * gx * gz;
      const y0 = o.y + dir.y * ta;
      const s = firstRoot(y0 - h0, dir.y - h1, -h2, tb - ta);
      if (Number.isFinite(s)) {
        hit.t = ta + s;
        if (s === 0 && side >= 0 && ta > 0) {
          // in by the side: out of the solid back the way the ray came
          hit.nx = side === 0 ? -si : 0; hit.ny = 0; hit.nz = side === 2 ? -sj : 0;
        } else {
          const u = u0 + gx * s, w = w0 + gz * s;
          const hx = (B + D * w) / res, hz = (C + D * u) / res, len = Math.hypot(hx, 1, hz);
          hit.nx = -hx / len; hit.ny = 1 / len; hit.nz = -hz / len;
        }
        return hit;
      }
    }
    // a cell's far side at the grid's edge is worked by the same expression as the stretch's end
    // there, so a step is taken only onto a side strictly before the end, into a cell of the grid
    if (tb >= t1) return hit;
    if (nextI <= nextJ) { i += si; side = 0; } else { j += sj; side = 2; }
    ta = tb;
  }
}

const _cell = newGridCell();
