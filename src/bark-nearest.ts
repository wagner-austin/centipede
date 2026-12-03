/**
 * The nearest bark to a point, read from a tree's own triangles (tree-shape.ts's ScanModel): the signed
 * distance that says whether a point is inside the wood, and how far the camera, a feeler or a foot is
 * from it. The search reads the scan's triangle hash, cubes of HASH_CELL, nearest first.
 */
import * as THREE from "three";
import { seamNearest } from "./bark-seam.js";
import type { PartReader } from "./height-parts.js";
import { tableSlot } from "./int-table.js";
import type { PlacedTree } from "./tree-layout.js";
import { HASH_CELL, columnKey, fromScan, hashKey, toScan, type ScanModel, type TreeShape } from "./tree-shape.js";
import { held } from "./util.js";

/**
 * The nearest bark to a point: how far the point is outside it (negative inside the wood), the bark
 * point nearest it, and the unit way out of the wood there, so the point is the bark point plus the
 * way out times the gap.
 */
export interface BarkHit {
  gap: number; x: number; y: number; z: number; nx: number; ny: number; nz: number;
  /**
   * The triangle the bark point lies on, its index in the scan's mesh (-1 where none is found), and
   * that triangle's own outward unit normal. A point on the bark has no way out to read from where it
   * stands, and one a hair off it only float noise, so what is read on the bark is the face's.
   */
  tri: number;
  fx: number; fy: number; fz: number;
  /** The tree the bark is on (TreeLayout.woodNearest); null from one shape's own search, or where none is found. */
  tree: PlacedTree | null;
  /**
   * The search's work: how many hash cubes it looked up, how many of them it read the triangles of, and
   * how many triangles it measured the distance to.
   */
  cubes: number;
  read: number;
  measured: number;
}

/** A BarkHit with nothing found yet: no bark, so no point or way out (read only once gap is finite). */
export const newBarkHit = (): BarkHit => ({ gap: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, tri: -1, fx: NaN, fy: NaN, fz: NaN, tree: null, cubes: 0, read: 0, measured: 0 });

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
/** Reused triangle marks; only IDs touched by the preceding query need clearing. */
let _seen = new Uint8Array(0);
const _touched: number[] = [];
let _touchedCount = 0;

/** closest's triangle, the point it is asked about, and its answer; a triangle's sphere and normal. */
const _tri = new THREE.Triangle(), _from = new THREE.Vector3(), _q = new THREE.Vector3(), _sphere = new THREE.Vector4(), _face = new THREE.Vector3();

/** The point asked about, in the scan's plan. */
const _uv = { u: NaN, v: NaN };

/** A triangle's corners and its seam point, and its point nearest the point, units from the foot. */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _seam = new THREE.Vector3(), _w = new THREE.Vector3();

/**
 * Where a triangle's point nearest the point lies under the field, the point of it nearest the point
 * that stands over it, written to _q in scan metres: its seam's nearest (seamNearest), which only
 * answers nearer than `best`. How far it is (scan metres), or Infinity where none is nearer.
 */
function exposedOf<P>(s: TreeShape, m: ScanModel, t: number, x: number, y: number, z: number, under: PartReader<P>, best: number): number {
  fromScan(s, _q.x, _q.y, _q.z, _w);
  if (_w.y >= under.read(_w.x, _w.z, 0).y) return _q.distanceTo(_from);
  // its own point is buried: what of it stands over the field begins at its seam
  for (const [k, v] of [[0, _a], [3, _b], [6, _c]] as const) {
    v.fromArray(m.corners, t * 9 + k);
    fromScan(s, v.x, v.y, v.z, v);
  }
  const d = seamNearest(_a, _b, _c, x, y, z, under, best * s.k, _seam);
  if (d >= best * s.k) return Infinity;
  toScan(s, _seam.x, _seam.z, _uv);
  _q.set(_uv.u, _seam.y / s.k, _uv.v);
  return _q.distanceTo(_from);
}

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
 * Under a field (`under`), bark the field buries is none: a triangle whose point nearest the point
 * lies under the field offers its point nearest it that stands over the field, on its seam
 * (seamNearest), and one the field buries whole offers none. What stands over the field is exposed
 * bark, or the seam where the ground meets it, and its nearest point is either some triangle's own
 * nearest point, standing over the field, or on the seam: where it stands clear of the field, every
 * point round it on the bark is no nearer, so it is the nearest point of each triangle it lies on. The
 * side then is that triangle's face's, which is only the wood's side of the point where its nearest
 * bark is not buried: the solid's inside is read apart from it (TreeLayout.woodGap).
 *
 * Args:
 *   s (TreeShape): the tree.
 *   x, y, z (number): the point, units from the foot.
 *   reach (number): how near the bark must be (units).
 *   under (PartReader<P> | null): the field the tree stands in, read in units from its foot, whose
 *     buried bark is no answer; null for all the bark, buried or not, as the wood's own inside and gap
 *     read it.
 *   hit (BarkHit): written, units from the foot; its gap is Infinity where no bark is within reach.
 *
 * Returns:
 *   BarkHit: hit.
 */
export function barkNearest<P>(s: TreeShape, x: number, y: number, z: number, reach: number, under: PartReader<P> | null, hit: BarkHit): BarkHit {
  hit.gap = Infinity;
  hit.tri = -1;
  hit.tree = null;
  hit.cubes = 0;
  hit.read = 0;
  hit.measured = 0;
  const m = s.scan, { u, v } = toScan(s, x, z, _uv), h = y / s.k, r = Math.min(reach / s.k, HASH_CELL);
  const [lu, lh, lv] = m.lo, [hu, hh, hv] = m.hi;
  if (u < lu - r || u > hu + r || h < lh - r || h > hh + r || v < lv - r || v > hv + r) return hit;
  // the nearest so far: how far, its side and how squarely the point faces it (-Infinity: none yet),
  // where it is and the way out, and its triangle and that triangle's face
  let best = r, side = NaN, square = -Infinity, bu = NaN, bh = NaN, bv = NaN, ou = NaN, oh = NaN, ov = NaN;
  let tri = -1, wu = NaN, wh = NaN, wv = NaN;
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
  for (let i = 0; i < _touchedCount; i++) _seen[held(_touched[i], i, _touched.length)] = 0;
  _touchedCount = 0;
  if (_seen.length < m.spheres.length / 4) _seen = new Uint8Array(m.spheres.length / 4);
  for (let c = 0; c < cubes; c++) {
    if (held(_cubeDist[c], c, _cubeDist.length) > best) break;
    const cube = held(_cubeSlot[c], c, _cubeSlot.length), last = held(end[cube], cube, end.length);
    hit.read++;
    // Without a field, a triangle gives the same answer in every cube. Keep its first encounter;
    // a later encounter cannot improve a nearer bound or an equal-distance, equal-facing tie.
    // Field seams depend on the current search bound and must still be evaluated at each encounter.
    // A bounding sphere farther off than the nearest found cannot offer a nearer point.
    for (let n = held(start[cube], cube, start.length); n < last; n++) {
      const t = held(items[n], n, items.length);
      if (under === null) {
        if (_seen[t] === 1) continue;
        _seen[t] = 1;
        _touched[_touchedCount++] = t;
      }
      _sphere.fromArray(m.spheres, t * 4);
      const sx = u - _sphere.x, sy = h - _sphere.y, sz = v - _sphere.z;
      if (Math.sqrt(sx * sx + sy * sy + sz * sz) - _sphere.w > best) continue;
      closest(m, t, u, h, v);
      hit.measured++;
      const distance = _q.distanceTo(_from);
      if (distance > best) continue;
      // under a field, only what stands over it is bark the point may find, its seam included
      const d = under === null ? distance : exposedOf(s, m, t, x, y, z, under, best);
      if (d > best) continue;
      const dx = u - _q.x, dy = h - _q.y, dz = v - _q.z;
      // how squarely the point faces it, times d: the triangles it is weighed against are as near
      _face.fromArray(m.normals, t * 3);
      const fu = _face.x, fh = _face.y, fv = _face.z, facing = dx * fu + dy * fh + dz * fv;
      if (d < best || Math.abs(facing) > square) {
        best = d; side = facing < 0 ? -1 : 1; square = Math.abs(facing); bu = _q.x; bh = _q.y; bv = _q.z;
        tri = t; wu = fu; wh = fh; wv = fv;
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
  hit.tri = tri;
  hit.fx = s.cos * wu - s.sin * wv;
  hit.fy = wh;
  hit.fz = s.sin * wu + s.cos * wv;
  return hit;
}

const _bark = newBarkHit();

/**
 * Whether (x, y, z), units from the foot (y above it), with no bark within HASH_CELL of it, is in the
 * wood: whether an odd number of its column's crossings (ScanModel.crossings) lie above it. No bark
 * comes within HASH_CELL of the point, and its column's middle line (a float32, some 1e-9 m off the
 * true middle) passes within HASH_CELL / sqrt 2 of it, so the stretch between them crosses no bark and
 * the point is on that line's side at its height. A point off every column of the hash has no triangle
 * above or below it: outside.
 */
export function deepInWood(s: TreeShape, x: number, y: number, z: number): boolean {
  const m = s.scan, { u, v } = toScan(s, x, z, _uv), h = y / s.k;
  const slot = tableSlot(m.crossings, columnKey(cell(u), cell(v)));
  if (slot === -1) return false;
  // the first of the column's heights above the point, by halving
  const { start, end: ends } = m.crossings, heights = m.heights, end = held(ends[slot], slot, ends.length);
  let lo = held(start[slot], slot, start.length), hi = end;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (held(heights[mid], mid, heights.length) > h) hi = mid; else lo = mid + 1;
  }
  return (end - lo) % 2 === 1;
}

/**
 * How far (x, y, z), units from the foot (y above it), is outside the bark: negative inside the
 * wood. Where no bark is within HASH_CELL (barkNearest at its full reach), Infinity outside and
 * -Infinity deep in the wood (deepInWood).
 */
export function barkGap(s: TreeShape, x: number, y: number, z: number): number {
  const gap = barkNearest(s, x, y, z, Infinity, null, _bark).gap;
  if (gap !== Infinity) return gap;
  return deepInWood(s, x, y, z) ? -Infinity : Infinity;
}
