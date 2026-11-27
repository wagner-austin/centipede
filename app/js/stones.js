// The ground the centipede actually touches: the soil plus every low stone it climbs over.
//
// Each stone's real top surface is rasterised from its own triangles into a fine height grid, so a
// foot set on a stone stands on the mesh you see. A second, coarser grid gives the height the body
// rides at: the stone's top widened by the belly's half-width (so no edge pokes through the
// underside) and then ramped down at a slope a centipede's body can drape over, so the body tilts
// up onto a stone and back down rather than stepping.
import { terrainHeight } from "./terrain.js";

const TOP_RES = 0.02;
const BODY_RES = 0.03;
export const BELLY_HALF_WIDTH = 0.17;   // the belly's half-width, plates included
export const BODY_SLOPE = 0.85;         // steepest the body drapes over a stone (about 40 degrees)
const BLUR = 0.12;                      // how far the ramp's kinks are rounded off
const NONE = -1e9;
const NO_STONES = [];

// Highest point of the triangles over each cell centre of an n x n grid at (ox, oz).
function rasterTop(tris, ox, oz, n, res) {
  const out = new Float32Array(n * n).fill(NONE);
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tris[t], ay = tris[t + 1], az = tris[t + 2];
    const bx = tris[t + 3], by = tris[t + 4], bz = tris[t + 5];
    const cx = tris[t + 6], cy = tris[t + 7], cz = tris[t + 8];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - ox) / res - 0.5));
    const i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx, cx) - ox) / res - 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz) / res - 0.5));
    const j1 = Math.min(n - 1, Math.floor((Math.max(az, bz, cz) - oz) / res - 0.5));
    for (let j = j0; j <= j1; j++) {
      const pz = oz + (j + 0.5) * res;
      for (let i = i0; i <= i1; i++) {
        const px = ox + (i + 0.5) * res;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const y = l1 * ay + l2 * by + l3 * cy, k = j * n + i;
        if (y > out[k]) out[k] = y;
      }
    }
  }
  return out;
}

// Square max filter of half-width r cells, as two separable passes.
function dilate(src, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let m = NONE;
    for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) m = Math.max(m, src[j * n + k]);
    tmp[j * n + i] = m;
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let m = NONE;
    for (let k = Math.max(0, j - r); k <= Math.min(n - 1, j + r); k++) m = Math.max(m, tmp[k * n + i]);
    out[j * n + i] = m;
  }
  return out;
}

// h(p) = max over q of h(q) - slope * |p - q|, by a two-pass 8-neighbour chamfer sweep.
function slopeLimit(h, n, res, slope) {
  const a = slope * res, d = slope * res * Math.SQRT2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    let v = h[k];
    if (i > 0) v = Math.max(v, h[k - 1] - a);
    if (j > 0) {
      v = Math.max(v, h[k - n] - a);
      if (i > 0) v = Math.max(v, h[k - n - 1] - d);
      if (i < n - 1) v = Math.max(v, h[k - n + 1] - d);
    }
    h[k] = v;
  }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
    const k = j * n + i;
    let v = h[k];
    if (i < n - 1) v = Math.max(v, h[k + 1] - a);
    if (j < n - 1) {
      v = Math.max(v, h[k + n] - a);
      if (i < n - 1) v = Math.max(v, h[k + n + 1] - d);
      if (i > 0) v = Math.max(v, h[k + n - 1] - d);
    }
    h[k] = v;
  }
  return h;
}

// Box mean of half-width r cells, as two separable passes (run twice it is close to a Gaussian).
// Rounds off the ramp's kinks so the body's pitch changes gradually and rigid plates stay on it.
// Each pass slides a running sum along the line (the window shrinks at the grid's edges).
function blur(h, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  const pass = (src, dst, at) => {
    for (let line = 0; line < n; line++) {
      let s = 0;
      for (let k = 0; k <= Math.min(n - 1, r); k++) s += src[at(line, k)];
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - r), hi = Math.min(n - 1, i + r);
        dst[at(line, i)] = s / (hi - lo + 1);
        if (i + r + 1 < n) s += src[at(line, i + r + 1)];
        if (i - r >= 0) s -= src[at(line, i - r)];
      }
    }
  };
  pass(h, tmp, (j, i) => j * n + i);
  pass(tmp, out, (i, j) => j * n + i);
  return out;
}

// Bilinear over a grid of cell-centred samples; where some corners are empty (the stone's rim),
// the highest filled corner, so a foot near the edge stands on the stone rather than in it.
function sample(grid, ox, oz, n, res, x, z) {
  const fx = (x - ox) / res - 0.5, fz = (z - oz) / res - 0.5;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return NONE;
  const tx = fx - i, tz = fz - j, k = j * n + i;
  const a = grid[k], b = grid[k + 1], c = grid[k + n], d = grid[k + n + 1];
  if (a > NONE && b > NONE && c > NONE && d > NONE) {
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  return Math.max(a, b, c, d);
}

// A stone shape's own grids, worked out once from its triangles (9 floats each, centred on the
// origin with the base at y = 0, r its footprint radius and height its top): the fine top surface,
// and the body field before it meets the soil (widened by the belly plus the blur's reach, so the
// rounded field still clears the stone's top, then ramped down at the drape slope). Every stone of
// the shape reuses them, offset to where it lies.
export function stoneShape(tris, r, height) {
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

// Stones are found through a grid of CELL-sized buckets: each stone is listed in every bucket its
// body field overlaps, so a query looks only at the stones in the bucket under it.
const CELL = 4;
const cellKey = (i, j) => `${i}:${j}`;

export class StoneField {
  constructor() { this.stones = []; this.cells = new Map(); }

  bucketsOf(s) {
    const keys = [];
    for (let i = Math.floor((s.x - s.half) / CELL); i <= Math.floor((s.x + s.half) / CELL); i++) {
      for (let j = Math.floor((s.z - s.half) / CELL); j <= Math.floor((s.z + s.half) / CELL); j++) keys.push(cellKey(i, j));
    }
    return keys;
  }

  index(s) {
    for (const key of this.bucketsOf(s)) {
      const list = this.cells.get(key);
      if (list) list.push(s); else this.cells.set(key, [s]);
    }
  }

  unindex(s) {
    for (const key of this.bucketsOf(s)) {
      const list = this.cells.get(key);
      const at = list.indexOf(s);
      list.splice(at, 1);
      if (list.length === 0) this.cells.delete(key);
    }
  }

  near(x, z) { return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NO_STONES; }

  remove(s) {
    this.unindex(s);
    this.stones.splice(this.stones.indexOf(s), 1);
  }

  // Move every stone by (dx, dz): the world wrapped round under the centipede.
  shift(dx, dz) {
    this.cells.clear();
    for (const s of this.stones) {
      s.x += dx; s.z += dz; s.tox += dx; s.toz += dz; s.box += dx; s.boz += dz;
      this.index(s);
    }
  }

  // Add a stone of a given shape (from stoneShape) with its centre at (x, z) and its base at height
  // y. Only the blend into the soil under it is worked out here; the shape's own grids are reused.
  // Returns the stone's record.
  add(shape, x, y, z) {
    const { r, half, nT, nB } = shape;
    const tox = x - r - 0.05, toz = z - r - 0.05;
    const box = x - half, boz = z - half;
    const top = new Float32Array(nT * nT);
    for (let k = 0; k < top.length; k++) top[k] = shape.top[k] > NONE ? shape.top[k] + y : NONE;
    const floored = new Float32Array(nB * nB);
    for (let j = 0; j < nB; j++) for (let i = 0; i < nB; i++) {
      // never blur toward the "nothing here" value: soil height is the floor the ramp blends into
      const k = j * nB + i, ramp = shape.ramped[k];
      floored[k] = Math.max(ramp > NONE ? ramp + y : NONE, terrainHeight(box + (i + 0.5) * BODY_RES, boz + (j + 0.5) * BODY_RES));
    }
    const br = Math.round(BLUR / BODY_RES);
    const body = blur(blur(floored, nB, br), nB, br);
    const stone = { x, z, r, half, peak: shape.peak + y, top, tox, toz, nT, body, box, boz, nB };
    this.stones.push(stone);
    this.index(stone);
    return stone;
  }

  // Height of the stones alone at (x, z), or -Infinity where there is none.
  stoneTop(x, z) {
    let h = NONE;
    for (const s of this.near(x, z)) {
      if (Math.abs(x - s.x) > s.r + 0.05 || Math.abs(z - s.z) > s.r + 0.05) continue;
      h = Math.max(h, sample(s.top, s.tox, s.toz, s.nT, TOP_RES, x, z));
    }
    return h > NONE ? h : -Infinity;
  }

  // What a foot stands on.
  surface(x, z) { return Math.max(terrainHeight(x, z), this.stoneTop(x, z)); }

  // What the body rides on: never lower than the surface, smoothed over stones.
  body(x, z) {
    let h = terrainHeight(x, z);
    for (const s of this.near(x, z)) {
      if (Math.abs(x - s.x) > s.half || Math.abs(z - s.z) > s.half) continue;
      h = Math.max(h, sample(s.body, s.box, s.boz, s.nB, BODY_RES, x, z));
    }
    return h;
  }

  // The stone (if any) whose top is under (x, z).
  stoneAt(x, z) {
    for (const s of this.near(x, z)) {
      if (Math.abs(x - s.x) > s.r + 0.05 || Math.abs(z - s.z) > s.r + 0.05) continue;
      if (sample(s.top, s.tox, s.toz, s.nT, TOP_RES, x, z) > NONE) return s;
    }
    return null;
  }
}
