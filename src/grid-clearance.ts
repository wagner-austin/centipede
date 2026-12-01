/** Continuous clearance of a segment's square tube above a height grid's bilinear/flat cells. */
import type * as THREE from "three";
import { NONE, cellHeight, newGridCell, readGridCell, type GridCell } from "./grid.js";
import type { Grid } from "./grid-cast.js";

/** A clipped square corner's vertical clearance over the shared cell surface at time t. */
function cornerGap(cell: GridCell, p: THREE.Vector3, d: THREE.Vector3, t: number, gap: number,
  x: number, z: number, res: number, sx: number, sz: number): number {
  const px = Math.max(x, Math.min(x + res, p.x + d.x * t + sx * gap));
  const pz = Math.max(z, Math.min(z + res, p.z + d.z * t + sz * gap));
  const u = (px - x) / res, w = (pz - z) / res;
  const h = cellHeight(cell, u, w);
  return p.y + d.y * t - (h + gap);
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
  const cuts = [lo, hi];
  for (const [origin, rate, edge] of [[p.x, d.x, x], [p.z, d.z, z]] as const) {
    if (rate === 0) continue;
    for (const boundary of [edge, edge + res]) for (const sign of [-1, 1]) {
      const t = (boundary - origin - sign * gap) / rate;
      if (t > lo && t < hi) cuts.push(t);
    }
  }
  cuts.sort((a, b) => a - b);
  let a = lo;
  for (const b of cuts.slice(1)) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const f0 = cornerGap(cell, p, d, a, gap, x, z, res, sx, sz);
      const f1 = cornerGap(cell, p, d, b, gap, x, z, res, sx, sz);
      if (f0 < 0 || f1 < 0) return false;
      const fm = cornerGap(cell, p, d, (a + b) / 2, gap, x, z, res, sx, sz);
      // Parameterize this interval by u in[0,1], avoiding division by a tiny time span.
      const A = 2 * (f0 + f1 - 2 * fm), B = f1 - f0 - A;
      if (A > 0 && B < 0 && -B < 2 * A && f0 - B * B / (4 * A) < 0) return false;
    }
    a = b;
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
