/** Continuous clearance of a segment's square tube above a height grid's bilinear/flat cells. */
import type * as THREE from "three";
import { NONE, cellHeight, newGridCell, readGridCell, type GridCell } from "./grid.js";
import type { Grid } from "./grid-cast.js";
import { held } from "./util.js";

/** A clipped square corner's vertical clearance over the shared cell surface at time t. */
function cornerGap(cell: GridCell, p: THREE.Vector3, d: THREE.Vector3, t: number, gap: number,
  x: number, z: number, res: number, px: number, pz: number): number {
  const u = (Math.max(x, Math.min(x + res, px)) - x) / res;
  const w = (Math.max(z, Math.min(z + res, pz)) - z) / res;
  return p.y + d.y * t - (cellHeight(cell, u, w) + gap);
}

/**
 * Sorted time endpoints and interior square-clipping events for a moving square over one cell on
 * [lo, hi]. Between consecutive times every clipped corner moves affinely inside the cell.
 */
export function cellCuts(lo: number, hi: number, p: THREE.Vector3, d: THREE.Vector3, gap: number,
  x: number, z: number, res: number): number[] {
  const cuts = [lo, hi];
  for (const [origin, rate, edge] of [[p.x, d.x, x], [p.z, d.z, z]] as const) {
    if (rate === 0) continue;
    for (const target of [edge + gap, edge + res - gap]) {
      const t = (target - origin) / rate;
      if (t > lo && t < hi) cuts.push(t);
    }
  }
  cuts.sort((a, b) => a - b);
  return cuts;
}

/**
 * Whether a moving square stands gap above this cell wherever they overlap. Its four clipped
 * corners maximize a bilinear height. Between clipping events every corner is affine in t, so its
 * vertical clearance is quadratic; endpoints and the interior minimum certify the whole interval.
 */
function cellClears(cell: GridCell, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number,
  x: number, z: number, res: number): boolean {
  let lo = 0, hi = len;
  for (const [origin, rate, edge] of [[p.x, d.x, x], [p.z, d.z, z]] as const) {
    if (rate === 0) {
      if (origin + gap < edge || origin - gap > edge + res) return true;
    } else {
      const a = (edge - gap - origin) / rate, b = (edge + res + gap - origin) / rate;
      lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    }
  }
  if (lo > hi) return true;
  const cuts = cellCuts(lo, hi, p, d, gap, x, z, res);
  for (let k = 1; k < cuts.length; k++) {
    const a = held(cuts[k - 1], k - 1, cuts.length), b = held(cuts[k], k, cuts.length);
    const m = (a + b) / 2;
    const ax = p.x + d.x * a, az = p.z + d.z * a;
    const bx = p.x + d.x * b, bz = p.z + d.z * b;
    const mx = p.x + d.x * m, mz = p.z + d.z * m;
    for (const [xa, xm, xb] of [[ax - gap, mx - gap, bx - gap], [ax + gap, mx + gap, bx + gap]] as const) {
      for (const [za, zm, zb] of [[az - gap, mz - gap, bz - gap], [az + gap, mz + gap, bz + gap]] as const) {
        const f0 = cornerGap(cell, p, d, a, gap, x, z, res, xa, za);
        const f1 = cornerGap(cell, p, d, b, gap, x, z, res, xb, zb);
        if (f0 < 0 || f1 < 0) return false;
        const fm = cornerGap(cell, p, d, m, gap, x, z, res, xm, zm);
        // Parameterize this interval by u in [0, 1], avoiding division by a tiny time span.
        const A = 2 * (f0 + f1 - 2 * fm), B = f1 - f0 - A;
        const u = Math.max(0, Math.min(1, -B / (2 * A)));
        if (f0 + u * (B + A * u) < 0) return false;
      }
    }
  }
  return true;
}

/**
 * Certify a segment with horizontal half-width gap and vertical clearance gap over the grid.
 * This square tube contains the circular article; it is not exact Euclidean corner distance.
 * Cell closures are included on both sides of a discontinuity, including the grid's outer edge,
 * so rounding across an edge cannot expose a taller untested side. Equality is clear. Empty cells
 * contribute nothing. The finite segment includes both endpoints, including when len is zero.
 */
export function gridClearsTube(g: Grid, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  const ex = p.x + d.x * len, ez = p.z + d.z * len;
  const i0 = Math.max(0, Math.ceil((Math.min(p.x, ex) - gap - g.ox) / g.res - 0.5) - 1);
  const j0 = Math.max(0, Math.ceil((Math.min(p.z, ez) - gap - g.oz) / g.res - 0.5) - 1);
  const i1 = Math.min(g.n - 2, Math.floor((Math.max(p.x, ex) + gap - g.ox) / g.res - 0.5));
  const j1 = Math.min(g.n - 2, Math.floor((Math.max(p.z, ez) + gap - g.oz) / g.res - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    readGridCell(g.heights, g.n, i, j, _cell);
    if (_cell.top <= NONE) continue;
    if (!cellClears(_cell, p, d, len, gap, g.ox + (i + 0.5) * g.res, g.oz + (j + 0.5) * g.res, g.res)) return false;
  }
  return true;
}

const _cell = newGridCell();
