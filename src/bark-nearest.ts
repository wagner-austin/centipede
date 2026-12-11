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
import { HASH_CELL, WOOD_REACH, columnKey, fromScan, hashKey, toScan, type ScanModel, type TreeShape } from "./tree-shape.js";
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

/** How many fine hash cubes fit along one axis of a WOOD_REACH macro-cube. */
const MACRO_RATIO = Math.max(1, Math.round(WOOD_REACH / HASH_CELL));
const macroCell = (c: number): number => Math.floor(c / MACRO_RATIO);

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Cached DataView handles over a ScanModel's typed arrays for zero-overhead scalar reads in jitless engines. */
export interface ScanViews {
  readonly spheres: DataView;
  readonly corners: DataView;
  readonly normals: DataView;
  readonly start: DataView;
  readonly end: DataView;
  readonly items: DataView;
}

const _viewsCache = new WeakMap<ScanModel, ScanViews>();

/** Return cached DataView handles for scan `m`'s geometry and hash tables. */
export function scanViewsOf(m: ScanModel): ScanViews {
  const cached = _viewsCache.get(m);
  if (cached !== undefined) return cached;
  const views: ScanViews = {
    spheres: new DataView(m.spheres.buffer, m.spheres.byteOffset, m.spheres.byteLength),
    corners: new DataView(m.corners.buffer, m.corners.byteOffset, m.corners.byteLength),
    normals: new DataView(m.normals.buffer, m.normals.byteOffset, m.normals.byteLength),
    start: new DataView(m.hash.start.buffer, m.hash.start.byteOffset, m.hash.start.byteLength),
    end: new DataView(m.hash.end.buffer, m.hash.end.byteOffset, m.hash.end.byteLength),
    items: new DataView(m.hash.items.buffer, m.hash.items.byteOffset, m.hash.items.byteLength),
  };
  _viewsCache.set(m, views);
  return views;
}

/** Occupied WOOD_REACH macro-cubes per scan, so wide-reach queries skip empty air in O(1). */
const _macroCache = new WeakMap<ScanModel, Set<number>>();
function macroOf(m: ScanModel): Set<number> {
  const cached = _macroCache.get(m);
  if (cached !== undefined) return cached;
  const occupied = new Set<number>(), { keys } = m.hash;
  const span = 2 * 512;
  for (let s = 0; s < keys.length; s++) {
    const key = held(keys[s], s, keys.length);
    if (key === -1) continue;
    const k = (key % span) - 512, rest = Math.floor(key / span);
    const j = (rest % span) - 512, i = Math.floor(rest / span) - 512;
    occupied.add(hashKey(macroCell(i), macroCell(j), macroCell(k)));
  }
  _macroCache.set(m, occupied);
  return occupied;
}

/** How far q is along its axis from cube i of it, [i, i + 1) cubes: 0 inside it (scan metres). */
const off = (q: number, i: number): number => Math.max(0, i * HASH_CELL - q, q - (i + 1) * HASH_CELL);

/**
 * barkNearest's cubes that hold triangles in the box round the point, nearest first (of cubes as near,
 * in the order they were looked up): each one's distance from the point and its slot in the scan's
 * hash. They grow to the most a search has held (three along each axis at full reach).
 */
const HASH_TIE = 1e-12;
const _cubeDist: number[] = [], _cubeSlot: number[] = [];
/** Reused triangle marks; only IDs touched by the preceding query need clearing. */
let _seen = new Uint8Array(0);
const _touched: number[] = [];
let _touchedCount = 0;

/** Clear previously marked triangle IDs and grow the mark array to cover `tris` triangles. */
function resetSeen(tris: number): void {
  for (let i = 0; i < _touchedCount; i++) _seen[held(_touched[i], i, _touched.length)] = 0;
  _touchedCount = 0;
  if (_seen.length < tris) _seen = new Uint8Array(tris);
}

/** closest's answer and reference point, in scan coordinates. */
const _from = new THREE.Vector3(), _q = new THREE.Vector3();

/** The point asked about, in the scan's plan. */
const _uv = { u: NaN, v: NaN };

/** A triangle's corners and its seam point, and its point nearest the point, units from the foot. */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _seam = new THREE.Vector3(), _w = new THREE.Vector3();

/**
 * Closest point on triangle (a, b, c) to point p written to out (Ericson, Real-Time Collision
 * Detection, 5.1.5): pure scalar equivalent of THREE.Triangle.closestPointToPoint, preserving exact
 * vertex copies on corner regions.
 */
function closestPointOnTri(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  px: number, py: number, pz: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return out.set(ax, ay, az);
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out.set(bx, by, bz);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return out.set(ax + abx * v, ay + aby * v, az + abz * v);
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out.set(cx, cy, cz);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return out.set(ax + acx * w, ay + acy * w, az + acz * w);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return out.set(bx + (cx - bx) * w, by + (cy - by) * w, bz + (cz - bz) * w);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return out.set(ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w);
}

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
  const m = s.scan, { u, v } = toScan(s, x, z, _uv), h = y / s.k, r = Math.min(reach / s.k, WOOD_REACH);
  const [lu, lh, lv] = m.lo, [hu, hh, hv] = m.hi;
  if (u < lu - r || u > hu + r || h < lh - r || h > hh + r || v < lv - r || v > hv + r) return hit;
  // the nearest so far: how far, its side and how squarely the point faces it (-Infinity: none yet),
  // where it is and the way out, and its triangle and that triangle's face
  let best = r, side = NaN, square = -Infinity, bu = NaN, bh = NaN, bv = NaN, ou = NaN, oh = NaN, ov = NaN;
  let tri = -1, wu = NaN, wh = NaN, wv = NaN;
  const views = scanViewsOf(m);
  const spV = views.spheres, cV = views.corners, nV = views.normals, startV = views.start, endV = views.end, itemV = views.items;
  const i0 = cell(u), j0 = cell(h), k0 = cell(v);
  const ilo = cell(u - r), ihi = cell(u + r), jlo = cell(h - r), jhi = cell(h + r), klo = cell(v - r), khi = cell(v + r);
  const maxShell = Math.max(i0 - ilo, ihi - i0, j0 - jlo, jhi - j0, k0 - klo, khi - k0);
  const multiShell = maxShell > 0;
  if (multiShell) resetSeen(m.spheres.length / 4);
  // search outward shell by shell so nearby queries never look up far cubes past the nearest triangle found
  for (let shell = 0; shell <= maxShell; shell++) {
    let cubes = 0;
    if (shell === 0) {
      const found = tableSlot(m.hash, hashKey(i0, j0, k0));
      hit.cubes++;
      if (found !== -1) { _cubeDist[0] = 0; _cubeSlot[0] = found; cubes = 1; }
    } else {
      const floor = Math.min(off(u, i0 - shell), off(u, i0 + shell), off(h, j0 - shell), off(h, j0 + shell), off(v, k0 - shell), off(v, k0 + shell));
      if (floor > best + HASH_TIE) break;
      const macro = macroOf(m);
      const si0 = Math.max(ilo, i0 - shell), si1 = Math.min(ihi, i0 + shell);
      const sj0 = Math.max(jlo, j0 - shell), sj1 = Math.min(jhi, j0 + shell);
      const sk0 = Math.max(klo, k0 - shell), sk1 = Math.min(khi, k0 + shell);
      for (let mi = macroCell(si0); mi <= macroCell(si1); mi++) {
        for (let mj = macroCell(sj0); mj <= macroCell(sj1); mj++) {
          for (let mk = macroCell(sk0); mk <= macroCell(sk1); mk++) {
            if (!macro.has(hashKey(mi, mj, mk))) continue;
            const fi0 = Math.max(si0, mi * MACRO_RATIO), fi1 = Math.min(si1, (mi + 1) * MACRO_RATIO - 1);
            const fj0 = Math.max(sj0, mj * MACRO_RATIO), fj1 = Math.min(sj1, (mj + 1) * MACRO_RATIO - 1);
            const fk0 = Math.max(sk0, mk * MACRO_RATIO), fk1 = Math.min(sk1, (mk + 1) * MACRO_RATIO - 1);
            for (let i = fi0; i <= fi1; i++) for (let j = fj0; j <= fj1; j++) for (let k = fk0; k <= fk1; k++) {
              if (Math.max(Math.abs(i - i0), Math.abs(j - j0), Math.abs(k - k0)) !== shell) continue;
              const du = off(u, i), dh = off(h, j), dv = off(v, k), d = Math.sqrt(du * du + dh * dh + dv * dv);
              if (d > best + HASH_TIE) continue;
              const found = tableSlot(m.hash, hashKey(i, j, k));
              hit.cubes++;
              if (found === -1) continue;
              let slot = cubes++;
              for (; slot > 0; slot--) {
                const prev = slot - 1, far = held(_cubeDist[prev], prev, _cubeDist.length);
                if (d >= far) break;
                _cubeDist[slot] = far; _cubeSlot[slot] = held(_cubeSlot[prev], prev, _cubeSlot.length);
              }
              _cubeDist[slot] = d; _cubeSlot[slot] = found;
            }
          }
        }
      }
    }
    for (let c = 0; c < cubes; c++) {
      if (held(_cubeDist[c], c, _cubeDist.length) > best + HASH_TIE) break;
      const cube = held(_cubeSlot[c], c, _cubeSlot.length), last = endV.getUint32(cube << 2, LITTLE_ENDIAN);
      hit.read++;
      // A triangle gives its best answer on its first (nearest-cube) encounter because best only
      // tightens monotonically and seamNearest searches the whole triangle; skip later cube duplicates.
      // A bounding sphere farther off than the nearest found cannot offer a nearer point.
      for (let n = startV.getUint32(cube << 2, LITTLE_ENDIAN); n < last; n++) {
        const t = itemV.getUint32(n << 2, LITTLE_ENDIAN);
        if (multiShell) {
          if (_seen[t] === 1) continue;
          _seen[t] = 1;
          _touched[_touchedCount++] = t;
        }
        const sp = t << 5;
        const sr = spV.getFloat64(sp + 24, LITTLE_ENDIAN);
        const lim = best + HASH_TIE + sr;
        const sx = u - spV.getFloat64(sp, LITTLE_ENDIAN);
        if (sx > lim || sx < -lim) continue;
        const sy = h - spV.getFloat64(sp + 8, LITTLE_ENDIAN);
        if (sy > lim || sy < -lim) continue;
        const sz = v - spV.getFloat64(sp + 16, LITTLE_ENDIAN);
        if (sz > lim || sz < -lim || sx * sx + sy * sy + sz * sz > lim * lim) continue;
        const c0 = t * 36, n0 = t * 12;
        const ax = cV.getFloat32(c0, LITTLE_ENDIAN), ay = cV.getFloat32(c0 + 4, LITTLE_ENDIAN), az = cV.getFloat32(c0 + 8, LITTLE_ENDIAN);
        const fu = nV.getFloat32(n0, LITTLE_ENDIAN), fh = nV.getFloat32(n0 + 4, LITTLE_ENDIAN), fv = nV.getFloat32(n0 + 8, LITTLE_ENDIAN);
        // Point-to-plane distance is a lower bound on point-to-triangle distance; pad for float32 normals.
        if (Math.abs((u - ax) * fu + (h - ay) * fh + (v - az) * fv) > best + 1e-5 * (best + sr + 1)) continue;
        closestPointOnTri(
          ax, ay, az,
          cV.getFloat32(c0 + 12, LITTLE_ENDIAN), cV.getFloat32(c0 + 16, LITTLE_ENDIAN), cV.getFloat32(c0 + 20, LITTLE_ENDIAN),
          cV.getFloat32(c0 + 24, LITTLE_ENDIAN), cV.getFloat32(c0 + 28, LITTLE_ENDIAN), cV.getFloat32(c0 + 32, LITTLE_ENDIAN),
          u, h, v, _q,
        );
        hit.measured++;
        const dx0 = u - _q.x, dy0 = h - _q.y, dz0 = v - _q.z;
        const distance = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0);
        if (distance > best + HASH_TIE) continue;
        // under a field, only what stands over it is bark the point may find, its seam included
        const d = under === null ? distance : (_from.set(u, h, v), exposedOf(s, m, t, x, y, z, under, best));
        if (d > r || d > best + HASH_TIE) continue;
        const dx = u - _q.x, dy = h - _q.y, dz = v - _q.z;
        // how squarely the point faces it (|cos|): shared-edge projections from opposite vertex
        // orders can differ by 1-2 float64 ULPs (~1e-15), so distances within HASH_TIE break by
        // largest |cos| rather than letting a grazing back-face win by rounding noise
        const facing = dx * fu + dy * fh + dz * fv;
        const cos = d > 0 ? Math.abs(facing) / d : 1;
        if (d < best - HASH_TIE || cos > square) {
          best = Math.min(best, d); side = facing < 0 ? -1 : 1; square = cos; bu = _q.x; bh = _q.y; bv = _q.z;
          tri = t; wu = fu; wh = fh; wv = fv;
          // the way out: from the bark point toward the point, turned back where the point is inside, or
          // the face's own where the point is on the bark
          if (d > 0) { ou = (side * dx) / d; oh = (side * dy) / d; ov = (side * dz) / d; } else { ou = fu; oh = fh; ov = fv; }
        }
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
const _uvB = { u: NaN, v: NaN };

/** Squared distance between non-degenerate segment [a, b] and triangle edge [c, d] (Ericson 5.1.9). */
function segSegDistSq(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
): number {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = dx - cx, vy = dy - cy, vz = dz - cz;
  const wx = ax - cx, wy = ay - cy, wz = az - cz;
  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = ux * wx + uy * wy + uz * wz;
  const e = vx * vx + vy * vy + vz * vz;
  const f = vx * wx + vy * wy + vz * wz;
  const denom = a * e - b * b;
  let s = denom > 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
  else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
  const rx = wx + ux * s - vx * t, ry = wy + uy * s - vy * t, rz = wz + uz * s - vz * t;
  return rx * rx + ry * ry + rz * rz;
}

/** Whether segment [a, b] crosses triangle (v0, v1, v2) at parameter t in [0, 1] (Moller-Trumbore). */
function segCrossesTri(
  ax: number, ay: number, az: number, du: number, dh: number, dv: number,
  v0x: number, v0y: number, v0z: number,
  v1x: number, v1y: number, v1z: number,
  v2x: number, v2y: number, v2z: number,
): boolean {
  const e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
  const e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;
  const px = dh * e2z - dv * e2y, py = dv * e2x - du * e2z, pz = du * e2y - dh * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det === 0) return false;
  const inv = 1 / det;
  const tx = ax - v0x, ty = ay - v0y, tz = az - v0z;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return false;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (du * qx + dh * qy + dv * qz) * inv;
  if (v < 0 || u + v > 1) return false;
  const s = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return s >= 0 && s <= 1;
}

/** Whether segment [a, b] in scan coordinates comes strictly within sqrt(r2) of triangle t. */
function segTriCloserThan(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  du: number, dh: number, dv: number, len2: number, r2: number,
  v0x: number, v0y: number, v0z: number,
  v1x: number, v1y: number, v1z: number,
  v2x: number, v2y: number, v2z: number,
): boolean {
  closestPointOnTri(v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z, ax, ay, az, _q);
  const dax = _q.x - ax, day = _q.y - ay, daz = _q.z - az;
  if (dax * dax + day * day + daz * daz < r2) return true;
  if (len2 <= 1e-24) return false;
  closestPointOnTri(v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z, bx, by, bz, _q);
  const dbx = _q.x - bx, dby = _q.y - by, dbz = _q.z - bz;
  if (dbx * dbx + dby * dby + dbz * dbz < r2) return true;
  if (segCrossesTri(ax, ay, az, du, dh, dv, v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z)) return true;
  if (segSegDistSq(ax, ay, az, bx, by, bz, v0x, v0y, v0z, v1x, v1y, v1z) < r2) return true;
  if (segSegDistSq(ax, ay, az, bx, by, bz, v1x, v1y, v1z, v2x, v2y, v2z) < r2) return true;
  return segSegDistSq(ax, ay, az, bx, by, bz, v2x, v2y, v2z, v0x, v0y, v0z) < r2;
}

/**
 * Whether every triangle of tree s stands at least `gap` (units) away from segment [a, b], given in
 * units from the tree's foot. Checks every hash cube overlapped by the capsule's bounding box in one
 * pass, deduplicating shared triangles and pre-rejecting by each triangle's bounding sphere and plane slab.
 */
export function barkSegmentClear(
  s: TreeShape, ax: number, ay: number, az: number, bx: number, by: number, bz: number, gap: number,
): boolean {
  const m = s.scan, r = gap / s.k, r2 = r * r;
  const ua = toScan(s, ax, az, _uv), ub = toScan(s, bx, bz, _uvB);
  const au = ua.u, av = ua.v, bu = ub.u, bv = ub.v;
  const ha = ay / s.k, hb = by / s.k;
  const minU = Math.min(au, bu) - r, maxU = Math.max(au, bu) + r;
  const minH = Math.min(ha, hb) - r, maxH = Math.max(ha, hb) + r;
  const minV = Math.min(av, bv) - r, maxV = Math.max(av, bv) + r;
  const [lu, lh, lv] = m.lo, [hu, hh, hv] = m.hi;
  if (maxU < lu || minU > hu || maxH < lh || minH > hh || maxV < lv || minV > hv) return true;
  const du = bu - au, dh = hb - ha, dv = bv - av, len2 = du * du + dh * dh + dv * dv;
  const views = scanViewsOf(m);
  const spV = views.spheres, cV = views.corners, nV = views.normals, startV = views.start, endV = views.end, itemV = views.items;
  const ilo = cell(Math.max(minU, lu)), ihi = cell(Math.min(maxU, hu));
  const jlo = cell(Math.max(minH, lh)), jhi = cell(Math.min(maxH, hh));
  const klo = cell(Math.max(minV, lv)), khi = cell(Math.min(maxV, hv));
  const multiCube = ilo !== ihi || jlo !== jhi || klo !== khi;
  if (multiCube) resetSeen(m.spheres.length / 4);
  for (let i = ilo; i <= ihi; i++) for (let j = jlo; j <= jhi; j++) for (let k = klo; k <= khi; k++) {
    const slot = tableSlot(m.hash, hashKey(i, j, k));
    if (slot === -1) continue;
    const last = endV.getUint32(slot << 2, LITTLE_ENDIAN);
    for (let n = startV.getUint32(slot << 2, LITTLE_ENDIAN); n < last; n++) {
      const t = itemV.getUint32(n << 2, LITTLE_ENDIAN);
      if (multiCube) {
        if (_seen[t] === 1) continue;
        _seen[t] = 1;
        _touched[_touchedCount++] = t;
      }
      const sp = t << 5;
      const sr = spV.getFloat64(sp + 24, LITTLE_ENDIAN);
      const scx = spV.getFloat64(sp, LITTLE_ENDIAN);
      if (scx + sr < minU || scx - sr > maxU) continue;
      const scy = spV.getFloat64(sp + 8, LITTLE_ENDIAN);
      if (scy + sr < minH || scy - sr > maxH) continue;
      const scz = spV.getFloat64(sp + 16, LITTLE_ENDIAN);
      if (scz + sr < minV || scz - sr > maxV) continue;
      const proj = len2 > 1e-24
        ? Math.max(0, Math.min(1, ((scx - au) * du + (scy - ha) * dh + (scz - av) * dv) / len2))
        : 0;
      const sx = au + du * proj - scx, sy = ha + dh * proj - scy, sz = av + dv * proj - scz;
      const lim = sr + r;
      if (sx * sx + sy * sy + sz * sz >= lim * lim) continue;
      const c0 = t * 36, n0 = t * 12;
      const v0x = cV.getFloat32(c0, LITTLE_ENDIAN), v0y = cV.getFloat32(c0 + 4, LITTLE_ENDIAN), v0z = cV.getFloat32(c0 + 8, LITTLE_ENDIAN);
      const nx = nV.getFloat32(n0, LITTLE_ENDIAN), ny = nV.getFloat32(n0 + 4, LITTLE_ENDIAN), nz = nV.getFloat32(n0 + 8, LITTLE_ENDIAN);
      // Both segment endpoints on the same side of the triangle's plane past r (padded for float32 normals) certifies clearance.
      const rPlane = r + 1e-5 * (r + sr + 1);
      const da = (au - v0x) * nx + (ha - v0y) * ny + (av - v0z) * nz;
      const db = (bu - v0x) * nx + (hb - v0y) * ny + (bv - v0z) * nz;
      if ((da >= rPlane && db >= rPlane) || (da <= -rPlane && db <= -rPlane)) continue;
      if (segTriCloserThan(
        au, ha, av, bu, hb, bv, du, dh, dv, len2, r2,
        v0x, v0y, v0z,
        cV.getFloat32(c0 + 12, LITTLE_ENDIAN), cV.getFloat32(c0 + 16, LITTLE_ENDIAN), cV.getFloat32(c0 + 20, LITTLE_ENDIAN),
        cV.getFloat32(c0 + 24, LITTLE_ENDIAN), cV.getFloat32(c0 + 28, LITTLE_ENDIAN), cV.getFloat32(c0 + 32, LITTLE_ENDIAN),
      )) return false;
    }
  }
  return true;
}

/**
 * Distance (units) from (x, z) to the centre line of its HASH_CELL column in tree s, plus float32
 * slack: when no bark lies within this distance, the horizontal segment to the column's centre line
 * crosses no bark and deepInWood gives the point's exact side.
 */
export function barkColumnReach(s: TreeShape, x: number, z: number): number {
  const { u, v } = toScan(s, x, z, _uv);
  const du = u - (cell(u) + 0.5) * HASH_CELL, dv = v - (cell(v) + 0.5) * HASH_CELL;
  return (Math.sqrt(du * du + dv * dv) + 1e-6) * s.k;
}

/**
 * Whether (x, y, z), units from the foot (y above it), with no bark within barkColumnReach of it, is in the
 * wood: whether an odd number of its column's crossings (ScanModel.crossings) lie above it. No bark
 * comes within HASH_CELL of the point, and its column's middle line (a float32, some 1e-9 m off the
 * true middle) passes within HASH_CELL / sqrt 2 of it, so the stretch between them crosses no bark and
 * the point is on that line's side at its height. A point off every column of the hash has no triangle
 * above or below it: outside.
 */
export function deepInWood(s: TreeShape, x: number, y: number, z: number): boolean {
  const m = s.scan, { u, v } = toScan(s, x, z, _uv), h = y / s.k;
  if (u < m.lo[0] || u > m.hi[0] || h < m.lo[1] || h > m.hi[1] || v < m.lo[2] || v > m.hi[2]) return false;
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
