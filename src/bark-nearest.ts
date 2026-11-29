/**
 * The nearest bark to a point, read from a tree's own triangles (tree-shape.ts's ScanModel): the signed
 * distance that says whether a point is inside the wood, and how far the camera, a feeler or a foot is
 * from it. The search reads the scan's triangle hash, cubes of HASH_CELL, nearest first.
 */
import * as THREE from "three";
import { tableSlot } from "./int-table.js";
import { HASH_CELL, fromScan, hashKey, toScan, type ScanModel, type TreeShape } from "./tree-shape.js";
import { held } from "./util.js";

/**
 * The nearest bark to a point: how far the point is outside it (negative inside the wood), the bark
 * point nearest it, and the unit way out of the wood there, so the point is the bark point plus the
 * way out times the gap.
 */
export interface BarkHit {
  gap: number; x: number; y: number; z: number; nx: number; ny: number; nz: number;
  /**
   * The search's work: how many hash cubes it looked up, how many of them it read the triangles of, and
   * how many triangles it measured the distance to.
   */
  cubes: number;
  read: number;
  measured: number;
}

/** A BarkHit with nothing found yet: no bark, so no point or way out (read only once gap is finite). */
export const newBarkHit = (): BarkHit => ({ gap: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, cubes: 0, read: 0, measured: 0 });

/** The hash cube along one axis holding q (scan metres). */
const cell = (q: number): number => Math.floor(q / HASH_CELL);

/** How far q is along its axis from cube i of it, [i, i + 1) cubes: 0 inside it (scan metres). */
const off = (q: number, i: number): number => Math.max(0, i * HASH_CELL - q, q - (i + 1) * HASH_CELL);

/**
 * barkNearest's cubes that hold triangles in the box round the point, nearest first (of cubes as near,
 * in the order they were looked up): each one's distance from the point and its slot in the scan's
 * hash. They grow to the most a search has held (three along each axis at full reach).
 */
const _cubeDist: number[] = [], _cubeSlot: number[] = [];

/** closest's triangle, the point it is asked about, and its answer; a triangle's sphere and normal. */
const _tri = new THREE.Triangle(), _from = new THREE.Vector3(), _q = new THREE.Vector3(), _sphere = new THREE.Vector4(), _face = new THREE.Vector3();

/** The point asked about, in the scan's plan. */
const _uv = { u: NaN, v: NaN };

/**
 * The point of triangle t of a scan nearest (px, py, pz), written to _q: three.js's own closest point
 * (Ericson, Real-Time Collision Detection, 5.1.5), which the renderer already carries.
 */
function closest(m: ScanModel, t: number, px: number, py: number, pz: number): void {
  _tri.a.fromArray(m.corners, t * 9);
  _tri.b.fromArray(m.corners, t * 9 + 3);
  _tri.c.fromArray(m.corners, t * 9 + 6);
  _tri.closestPointToPoint(_from.set(px, py, pz), _q);
}

/**
 * The nearest bark to (x, y, z), units from the foot (y above it), within reach of it (and never
 * farther than HASH_CELL, all the triangle hash can answer). Read from the nearest triangle, its side
 * from that triangle's face: of the triangles equally near, the one the point faces most squarely, and
 * of those, the first read. Equally near is exact: where the nearest point is a corner several
 * triangles share, three.js copies that corner rather than working it out, so each of them is the same
 * distance off to the bit. It is where their faces can disagree about the side (an edge's two faces
 * always agree in that edge's own region). The search reads the hash cubes nearest first, and stops at
 * the first cube farther off than the nearest triangle found, or than the reach before one is: a
 * triangle's nearest point to the point lies in some cube the triangle is listed in, no nearer than
 * that cube is, so no cube left holds a nearer one. In each cube it measures only the triangles whose
 * bounding spheres come as near as the nearest found. hit.cubes counts the cubes it looked up, hit.read
 * those it read and hit.measured the triangles it measured.
 *
 * Args:
 *   s (TreeShape): the tree.
 *   x, y, z (number): the point, units from the foot.
 *   reach (number): how near the bark must be (units).
 *   hit (BarkHit): written, units from the foot; its gap is Infinity where no bark is within reach.
 *
 * Returns:
 *   BarkHit: hit.
 */
export function barkNearest(s: TreeShape, x: number, y: number, z: number, reach: number, hit: BarkHit): BarkHit {
  hit.gap = Infinity;
  hit.cubes = 0;
  hit.read = 0;
  hit.measured = 0;
  const m = s.scan, { u, v } = toScan(s, x, z, _uv), h = y / s.k, r = Math.min(reach / s.k, HASH_CELL);
  const [lu, lh, lv] = m.lo, [hu, hh, hv] = m.hi;
  if (u < lu - r || u > hu + r || h < lh - r || h > hh + r || v < lv - r || v > hv + r) return hit;
  // the nearest so far: how far, its side and how squarely the point faces it (-Infinity: none yet),
  // where it is and the way out
  let best = r, side = NaN, square = -Infinity, bu = NaN, bh = NaN, bv = NaN, ou = NaN, oh = NaN, ov = NaN;
  let cubes = 0;
  for (let i = cell(u - r); i <= cell(u + r); i++) for (let j = cell(h - r); j <= cell(h + r); j++) for (let k = cell(v - r); k <= cell(v + r); k++) {
    const found = tableSlot(m.hash, hashKey(i, j, k));
    hit.cubes++;
    if (found === -1) continue;
    const du = off(u, i), dh = off(h, j), dv = off(v, k), d = Math.sqrt(du * du + dh * dh + dv * dv);
    // kept in order of distance, nearest first: each farther cube before it moves up one place
    let slot = cubes++;
    for (; slot > 0; slot--) {
      const prev = slot - 1, far = held(_cubeDist[prev], prev, _cubeDist.length);
      if (d >= far) break;
      _cubeDist[slot] = far; _cubeSlot[slot] = held(_cubeSlot[prev], prev, _cubeSlot.length);
    }
    _cubeDist[slot] = d; _cubeSlot[slot] = found;
  }
  const { start, end, items } = m.hash;
  for (let c = 0; c < cubes; c++) {
    if (held(_cubeDist[c], c, _cubeDist.length) > best) break;
    const cube = held(_cubeSlot[c], c, _cubeSlot.length), last = held(end[cube], cube, end.length);
    hit.read++;
    // a triangle in several of these cubes is measured in each, to the same answer: it is found once as
    // nearest, and ties, equally near and equally square, change nothing. One whose bounding sphere
    // keeps farther off than the nearest found is not measured: no point of it can be nearer
    for (let n = held(start[cube], cube, start.length); n < last; n++) {
      const t = held(items[n], n, items.length);
      _sphere.fromArray(m.spheres, t * 4);
      const sx = u - _sphere.x, sy = h - _sphere.y, sz = v - _sphere.z;
      if (Math.sqrt(sx * sx + sy * sy + sz * sz) - _sphere.w > best) continue;
      closest(m, t, u, h, v);
      hit.measured++;
      const dx = u - _q.x, dy = h - _q.y, dz = v - _q.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > best) continue;
      // how squarely the point faces it, times d: the triangles it is weighed against are as near
      _face.fromArray(m.normals, t * 3);
      const fu = _face.x, fh = _face.y, fv = _face.z, facing = dx * fu + dy * fh + dz * fv;
      if (d < best || Math.abs(facing) > square) {
        best = d; side = facing < 0 ? -1 : 1; square = Math.abs(facing); bu = _q.x; bh = _q.y; bv = _q.z;
        // the way out: from the bark point toward the point, turned back where the point is inside, or
        // the face's own where the point is on the bark
        if (d > 0) { ou = (side * dx) / d; oh = (side * dy) / d; ov = (side * dz) / d; } else { ou = fu; oh = fh; ov = fv; }
      }
    }
  }
  if (square === -Infinity) return hit;
  hit.gap = side * best * s.k;
  fromScan(s, bu, bh, bv, hit);
  hit.nx = s.cos * ou - s.sin * ov;
  hit.ny = oh;
  hit.nz = s.sin * ou + s.cos * ov;
  return hit;
}

const _bark = newBarkHit();

/**
 * How far (x, y, z), units from the foot (y above it), is outside the bark: negative inside the
 * wood, Infinity where no bark is within HASH_CELL (barkNearest at its full reach).
 */
export function barkGap(s: TreeShape, x: number, y: number, z: number): number {
  return barkNearest(s, x, y, z, Infinity, _bark).gap;
}
