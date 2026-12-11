/**
 * Where a ray first enters the trees' wood, read exactly from each tree's own triangles (tree-shape.ts's
 * ScanModel): the HASH_CELL cubes of its triangle hash the ray crosses, in order along it, and the
 * triangles listed in each (board task 389b1076, decision post 9c02ab8c). Surface.cast takes the least
 * of this, the stones' entry and the soil's. Stepping toward the nearest bark instead closes on a face
 * the ray runs nearly along by ever shorter steps, and never settles beside a trunk.
 */
import * as THREE from "three";
import { scanViewsOf } from "./bark-nearest.js";
import { tableSlot } from "./int-table.js";
import type { PlacedTree, TreeLayout } from "./tree-layout.js";
import { HASH_CELL, hashKey, type TreeShape } from "./tree-shape.js";
import { WORLD_HALF } from "./terrain.js";
import { held } from "./util.js";

/**
 * A ray's first entry into the wood: how far along it, in t (Infinity where it enters none within its
 * reach), the tree and the triangle it enters (its index in the scan's mesh, -1 for none), and that
 * triangle's outward unit normal turned to the world. cubes and tested count the work: the hash cubes
 * looked up, and the triangles tested against the ray.
 */
export interface WoodEntry {
  t: number;
  tree: PlacedTree | null;
  tri: number;
  fx: number; fy: number; fz: number;
  cubes: number;
  tested: number;
}

/** A WoodEntry with nothing entered yet. */
export const newWoodEntry = (): WoodEntry => ({ t: Infinity, tree: null, tri: -1, fx: NaN, fy: NaN, fz: NaN, cubes: 0, tested: 0 });

/** The t range of the ray within a mesh's bounds. */
const _asked: PlacedTree[] = [], _footX: number[] = [], _footZ: number[] = [];
const _range = { lo: 0, hi: 0 };
/** Reused triangle marks so a ray crossing adjacent cubes intersects each triangle at most once. */
let _castSeen = new Uint8Array(0);
const _castTouched: number[] = [];
let _castTouchedCount = 0;

/** Whether tree's twin with its foot at (x, z) is among those asked: its own feet lie WORLD_SIZE apart. */
function asked(tree: PlacedTree, x: number, z: number): boolean {
  for (let n = 0; n < _asked.length; n++) {
    if (_asked[n] === tree && Math.abs(held(_footX[n], n, _footX.length) - x) < WORLD_HALF && Math.abs(held(_footZ[n], n, _footZ.length) - z) < WORLD_HALF) return true;
  }
  return false;
}

/** The hash cube along one axis holding q (scan metres). */
const cell = (q: number): number => Math.floor(q / HASH_CELL);

/** The cube along one axis holding q, held to the cubes from lo's to hi's. */
const cellWithin = (q: number, lo: number, hi: number): number => Math.min(cell(hi), Math.max(cell(lo), cell(q)));

/**
 * Where the ray o + t d, t in [0, far], lies within lo to hi along one axis: the t range, empty (lo
 * past hi) where it lies wholly outside.
 */
function slab(o: number, d: number, lo: number, hi: number, range: { lo: number; hi: number }): void {
  if (d === 0) {
    if (o < lo || o > hi) range.lo = Infinity;
    return;
  }
  const a = (lo - o) / d, b = (hi - o) / d;
  range.lo = Math.max(range.lo, Math.min(a, b));
  range.hi = Math.min(range.hi, Math.max(a, b));
}

/** The next cube boundary along an axis from cube i, in t, and how far apart in t its boundaries lie. */
const nextAt = (o: number, d: number, i: number): number => d > 0 ? ((i + 1) * HASH_CELL - o) / d : d < 0 ? (i * HASH_CELL - o) / d : Infinity;
const across = (d: number): number => d === 0 ? Infinity : HASH_CELL / Math.abs(d);

/**
 * One tree's first entry along the ray from (ox, oy, oz), units from its foot (y above it), along
 * (dx, dy, dz) per unit t, no farther than far: the cubes the ray crosses inside the mesh's bounds,
 * walked in order (Amanatides and Woo, "A Fast Voxel Traversal Algorithm for Ray Tracing", 1987), and
 * in each the triangles listed there met by three.js's own Ray.intersectTriangle, which the renderer
 * already carries (both faces, edges included). The walk stops at the first cube whose far side lies
 * at or past the nearest entry found: where the ray meets a triangle lies in a cube that triangle's
 * bounding box meets, and buildScan lists it in every such cube, so no cube left holds a nearer one.
 * A point on two triangles' shared edge is met by both, to the same t, and the first read is kept.
 *
 * Args:
 *   s (TreeShape): the tree.
 *   ox, oy, oz (number): the ray's origin, units from the foot.
 *   d (THREE.Vector3): its direction, in world units per t.
 *   far (number): how far along it to look, in t.
 *   out (WoodEntry): t, tri and the face written where an entry nearer than out.t is found; cubes and
 *     tested added to.
 *
 * Returns:
 *   boolean: whether an entry nearer than out.t was found.
 */
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function treeEntry(s: TreeShape, ox: number, oy: number, oz: number, d: THREE.Vector3, far: number, out: WoodEntry): boolean {
  const m = s.scan, invK = 1 / s.k;
  const rx = (s.cos * ox + s.sin * oz) * invK, ry = oy * invK, rz = (-s.sin * ox + s.cos * oz) * invK;
  const sdx = (s.cos * d.x + s.sin * d.z) * invK, sdy = d.y * invK, sdz = (-s.sin * d.x + s.cos * d.z) * invK;
  const range = _range, [lu, lh, lv] = m.lo, [hu, hh, hv] = m.hi;
  range.lo = 0; range.hi = Math.min(far, out.t);
  slab(rx, sdx, lu, hu, range);
  slab(ry, sdy, lh, hh, range);
  slab(rz, sdz, lv, hv, range);
  if (range.lo > range.hi) return false;
  // the cube the ray is in where it comes within the bounds, held to the bounds' cubes against rounding
  let i = cellWithin(rx + sdx * range.lo, lu, hu), j = cellWithin(ry + sdy * range.lo, lh, hh), k = cellWithin(rz + sdz * range.lo, lv, hv);
  let ti = nextAt(rx, sdx, i), tj = nextAt(ry, sdy, j), tk = nextAt(rz, sdz, k);
  const di = across(sdx), dj = across(sdy), dk = across(sdz), hi = range.hi;
  const sx = Math.sign(sdx), sy = Math.sign(sdy), sz = Math.sign(sdz);
  let best = Infinity, tri = -1;
  const views = scanViewsOf(m), cV = views.corners, startV = views.start, endV = views.end, itemV = views.items;
  for (let q = 0; q < _castTouchedCount; q++) _castSeen[held(_castTouched[q], q, _castTouched.length)] = 0;
  _castTouchedCount = 0;
  if (_castSeen.length < m.spheres.length / 4) _castSeen = new Uint8Array(m.spheres.length / 4);
  for (;;) {
    const leave = Math.min(ti, tj, tk), slot = tableSlot(m.hash, hashKey(i, j, k));
    out.cubes++;
    if (slot !== -1) {
      const last = endV.getUint32(slot << 2, LITTLE_ENDIAN);
      for (let n = startV.getUint32(slot << 2, LITTLE_ENDIAN); n < last; n++) {
        const t = itemV.getUint32(n << 2, LITTLE_ENDIAN);
        if (_castSeen[t] === 1) continue;
        _castSeen[t] = 1;
        _castTouched[_castTouchedCount++] = t;
        out.tested++;
        const c0 = t * 36;
        const ax = cV.getFloat32(c0, LITTLE_ENDIAN), ay = cV.getFloat32(c0 + 4, LITTLE_ENDIAN), az = cV.getFloat32(c0 + 8, LITTLE_ENDIAN);
        const e1x = cV.getFloat32(c0 + 12, LITTLE_ENDIAN) - ax, e1y = cV.getFloat32(c0 + 16, LITTLE_ENDIAN) - ay, e1z = cV.getFloat32(c0 + 20, LITTLE_ENDIAN) - az;
        const e2x = cV.getFloat32(c0 + 24, LITTLE_ENDIAN) - ax, e2y = cV.getFloat32(c0 + 28, LITTLE_ENDIAN) - ay, e2z = cV.getFloat32(c0 + 32, LITTLE_ENDIAN) - az;
        const px = sdy * e2z - sdz * e2y, py = sdz * e2x - sdx * e2z, pz = sdx * e2y - sdy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det === 0) continue;
        const inv = 1 / det;
        const tx = rx - ax, ty = ry - ay, tz = rz - az;
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (sdx * qx + sdy * qy + sdz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const at = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (at >= 0 && at <= hi && at < best) { best = at; tri = t; }
      }
    }
    if (best <= leave || leave >= hi) break;
    if (leave === ti) { i += sx; ti += di; } else if (leave === tj) { j += sy; tj += dj; } else { k += sz; tk += dk; }
  }
  if (tri === -1) return false;
  out.t = best;
  out.tri = tri;
  const n0 = tri * 12, nV = views.normals;
  const fu = nV.getFloat32(n0, LITTLE_ENDIAN), fh = nV.getFloat32(n0 + 4, LITTLE_ENDIAN), fv = nV.getFloat32(n0 + 8, LITTLE_ENDIAN);
  out.fx = s.cos * fu - s.sin * fv;
  out.fy = fh;
  out.fz = s.sin * fu + s.cos * fv;
  return true;
}

/**
 * How far in plan a ray runs reaching far along direction d (d's length in plan times far), held to
 * the reach woodEntry answers: one twin of each tree is asked, the one the ray's points name, so a ray
 * long enough to meet two of a tree's twins is outside it (Codex's review of 02:05, board task
 * 389b1076). Surface.cast asks it of the ray's whole reach, wherever its entry is found.
 *
 * Args:
 *   d (THREE.Vector3): the ray's direction, of any length.
 *   far (number): how far along it, in t.
 *
 * Returns:
 *   number: the run in plan, at most WORLD_HALF.
 *
 * Raises:
 *   Error: WOOD_ENTRY_PAST_HALF_WORLD when the run is past WORLD_HALF, NaN and Infinity included.
 */
export function withinHalfWorld(d: THREE.Vector3, far: number): number {
  const plan = Math.hypot(d.x, d.z) * far;
  if (!(plan <= WORLD_HALF)) {
    throw new Error(`WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching ${String(far)} along (${String(d.x)}, ${String(d.y)}, ${String(d.z)}) runs ${String(plan)} in plan, past half the world's ${String(WORLD_HALF)}`);
  }
  return plan;
}

/**
 * Where a ray first enters any tree's wood within far along it. The trees are those TreeLayout.nearWood
 * names at points along the ray no more than woodReach apart in plan, each twin of a tree (toLocal's,
 * nearest the point it was named at, its feet WORLD_SIZE apart) asked once: a tree is listed in every
 * cell within sqrt(2) HASH_CELL, scaled to it, of its wood along either world axis, and woodReach is
 * HASH_CELL scaled to the least of the trees, so every point of the ray lies within that of a point it
 * is asked from, and the twin it meets there is the one named.
 *
 * Args:
 *   layout (TreeLayout): the trees.
 *   ray (THREE.Ray): the ray, in world coordinates; t counts its direction's length.
 *   far (number): how far along it to look, in t.
 *   out (WoodEntry): written: its t Infinity and tree null where the ray enters no wood within far.
 *
 * Returns:
 *   WoodEntry: out.
 *
 * Raises:
 *   Error: WOOD_ENTRY_PAST_HALF_WORLD from a ray running farther than half the world in plan
 *     (withinHalfWorld).
 */
export function woodEntry(layout: TreeLayout, ray: THREE.Ray, far: number, out: WoodEntry): WoodEntry {
  out.t = Infinity; out.tree = null; out.tri = -1; out.cubes = 0; out.tested = 0;
  const o = ray.origin, d = ray.direction, plan = withinHalfWorld(d, far);
  // where no tree stands woodReach is Infinity, and the origin alone is asked
  const points = Math.ceil(plan / layout.woodReach);
  _asked.length = 0; _footX.length = 0; _footZ.length = 0;
  for (let n = 0; n <= points; n++) {
    const t = points === 0 ? 0 : (far * n) / points, x = o.x + d.x * t, z = o.z + d.z * t;
    for (const tree of layout.nearWood(x, z)) {
      // the twin of the tree nearest this point: its foot, in the ray's coordinates
      const p = layout.toLocal(tree, x, z), fx = x - p.x, fz = z - p.z;
      if (asked(tree, fx, fz)) continue;
      _asked.push(tree); _footX.push(fx); _footZ.push(fz);
      if (treeEntry(tree.shape, o.x - fx, o.y - tree.y, o.z - fz, d, far, out)) out.tree = tree;
    }
  }
  return out;
}
