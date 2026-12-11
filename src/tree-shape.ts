/**
 * A tree's one authoritative shape (docs/plans/trees.md, revision 4): a scanned trunk mesh
 * (tree-scan.ts) stood at its own turn and scale. Everything a foot, leg, body, butterfly or camera
 * asks of a tree answers from that mesh, and the drawn parts (tree-mesh.ts) are cut from it.
 *
 * Worked out once per scan, in the scan's own metres, since a uniform scale keeps every slope:
 * - a top-height grid: the highest bark over each cell, from the triangles that start below
 *   CONTACT_CAP, over its centre (grid.ts's rasterTop, shared with the stones) and along every edge
 *   through it (raiseEdges), so upright bark marks the cells it stands in. That is what a foot stands on.
 * - walls: cells whose bark rises past the cap, is steeper than ROOT_SLOPE_MAX (the steepest rise along
 *   x and along z together), or stands up inside the cell, and every cell the open soil cannot reach.
 *   The head keeps off these as it does boulders. Down each column the wall and bark cells nearest
 *   each cell are kept (columnMarks), from which the exact distance from any point to the nearest
 *   wall or bark cell's square is read a column at a time (nearestSquare).
 * - a hash of every triangle in cubes of HASH_CELL, for the signed distance to the bark in three
 *   dimensions (whether a point is inside the wood, and how far the camera is from it), which
 *   bark-nearest.ts searches, and the plan middle of every column of those cubes, which the wood's
 *   coarse grid is laid from.
 */
import { NONE, raiseEdges, rasterTop, sample } from "./grid.js";
import {
  columnMarks, enclose, isMarked, nearestSquare, newSquareHit, type ColumnMarks, type SquareHit,
} from "./grid-marks.js";
import { held } from "./held.js";
import { intTable, type IntTable } from "./int-table.js";
import type { TrunkMesh } from "./trunk-codec.js";

export { columnMarks, enclose, isMarked, nearestSquare, newSquareHit, type ColumnMarks, type SquareHit };

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

/** Game units in a metre: 1 unit is 0.75 cm, so a centipede of 4 units is 3 cm long. */
export const METRE = 400 / 3;
/**
 * Bark that starts above this is never floor (scan metres; about 5 units at the scale drawn). It is a
 * float32, the precision of the mesh and the grids it is compared with, so a vertex can stand at it.
 */
export const CONTACT_CAP = Math.fround(0.075);
/** The steepest bark a foot is set on, measured walking (tests/browser/root-slope.test.ts): 20 degrees. */
export const ROOT_SLOPE_MAX = 0.36;
/** Every tree's bark stays this far from the starting body (units). */
export const START_CLEAR = 25;
/** The contact grid's cell (scan metres; 1 cm, 0.60 to 0.73 units at the scale drawn). */
export const GRID_RES = 0.01;
/** How far the contact grid reaches past the low bark (scan metres; 30 to 37 units at the scale drawn). */
export const GRID_MARGIN = 0.5;
/** The triangle hash's cube (scan metres; 1.2 to 1.47 units drawn), keeping each cube to a handful of triangles. */
export const HASH_CELL = 0.02;
/** How far a signed-distance bark search reaches (scan metres; 6.08 to 7.68 units drawn, past feeler reach). */
export const WOOD_REACH = 0.12;

/** The nearest wall to a point: where it is, the unit direction from it to the point, and how far. */
export interface WallHit { x: number; z: number; nx: number; nz: number; dist: number }

/** A WallHit with nothing found yet: no wall, so no point or direction (read only once dist is finite). */
export const newWallHit = (): WallHit => ({ x: NaN, z: NaN, nx: NaN, nz: NaN, dist: Infinity });

/** A scan's contact data, in its own metres. */
export interface ScanModel {
  readonly id: string;
  readonly mesh: TrunkMesh;
  /** Each triangle's unit face normal, 3 floats a triangle. */
  readonly normals: Float32Array;
  /** The grid's corner and cells per side. */
  readonly ox: number;
  readonly oz: number;
  readonly n: number;
  /** What a foot stands on: a walkable bark cell's top above the foot (below it where the bark runs under the foot's soil), NONE on the soil and on a wall. */
  readonly floor: Float32Array;
  /** The wall cells and the bark cells nearest each cell in its column, which nearestSquare reads. */
  readonly wallMarks: ColumnMarks;
  readonly barkMarks: ColumnMarks;
  /** The cells that are not walls, likewise, which a point inside a wall is pushed out to. */
  readonly freeMarks: ColumnMarks;
  /**
   * 1 for each cell some triangle under CONTACT_CAP covers in plan, at any height (its centre, or one of
   * its edges through the cell), else 0: the only cells over which wood can lie at or under the cap.
   */
  readonly woodCells: Uint8Array;
  /** The farthest any bark cell is from the foot in plan (metres). */
  readonly footprint: number;
  /** The farthest any of the contact grid's corners is from the foot in plan (metres). */
  readonly ground: number;
  /** The mesh's bounds. */
  readonly lo: readonly [number, number, number];
  readonly hi: readonly [number, number, number];
  /** The triangles whose bounding boxes meet each HASH_CELL cube, by hashKey. */
  readonly hash: IntTable;
  /** Each triangle's corners in the order its indices name them, x y z each: 9 floats a triangle. */
  readonly corners: Float32Array;
  /** Each triangle's bounding sphere: its corners' mean, and the farthest corner from it, 4 a triangle. */
  readonly spheres: Float64Array;
  /** The plan middle (u, v) of every column of cubes holding a triangle, two floats a column. */
  readonly columns: Float32Array;
  /**
   * Where the upright line through each such column's middle crosses the closed shell (closeCut), by
   * columnKey: each column's run of the table's items holds its heights (scan metres), ascending, as
   * float32 bits, and `heights` reads that one buffer as float32s. A point is inside the shell where an
   * odd number of them lie above it.
   */
  readonly crossings: IntTable;
  readonly heights: Float32Array;
}

/** A plan column of hash cubes' own key: its two indices, each offset into [0, 2 HASH_BIAS). */
export const columnKey = (i: number, k: number): number => (i + HASH_BIAS) * 2 * HASH_BIAS + (k + HASH_BIAS);

/**
 * Which side of the upright line through (pu, pv) a triangle's edge from (au, av) to (bu, bv) passes
 * in plan: 1 where the line is on the edge's left as it runs, -1 on its right. The turn is worked from
 * each end and the two told apart, f(a, b) - f(b, a), which swapping the ends negates to the bit (a
 * float subtraction's operands swapped negate its answer exactly), so the two triangles sharing an edge
 * read the one side however its rounding falls. An exact 0, the line on the edge, is broken by moving
 * the line a vanishing (e, e^2) (simulation of simplicity). An edge upright in plan, which no line
 * crosses, has no side: its turn and both its tie terms are 0.
 */
export function edgeSide(au: number, av: number, bu: number, bv: number, pu: number, pv: number): number {
  const o = ((bu - au) * (pv - av) - (bv - av) * (pu - au)) - ((au - bu) * (pv - bv) - (av - bv) * (pu - bu));
  // moved by (e, e^2), o gains 2 ((bu - au) e^2 - (bv - av) e): the e term rules unless the edge runs along u
  return o !== 0 ? Math.sign(o) : bv !== av ? Math.sign(av - bv) : Math.sign(bu - au);
}

/**
 * Each column's crossings: the height at which the upright line through its middle meets each
 * triangle listed in it whose plan holds the line (edgeSide alike on all three edges), sorted.
 */
function columnCrossings(tris: Float32Array, columns: ReadonlyMap<number, { readonly u: number; readonly v: number; readonly tris: readonly number[] }>): Pick<ScanModel, "crossings" | "heights"> {
  const runs = new Map<number, number[]>();
  const tView = new DataView(tris.buffer, tris.byteOffset, tris.byteLength);
  for (const [key, c] of columns) {
    const met: number[] = [];
    const cu = c.u, cv = c.v, list = c.tris;
    for (let idx = 0; idx < list.length; idx++) {
      const base = held(list[idx], idx, list.length) * 9;
      const ax = tView.getFloat32(base << 2, LITTLE_ENDIAN), ay = tView.getFloat32((base + 1) << 2, LITTLE_ENDIAN), az = tView.getFloat32((base + 2) << 2, LITTLE_ENDIAN);
      const bx = tView.getFloat32((base + 3) << 2, LITTLE_ENDIAN), by = tView.getFloat32((base + 4) << 2, LITTLE_ENDIAN), bz = tView.getFloat32((base + 5) << 2, LITTLE_ENDIAN);
      const cx = tView.getFloat32((base + 6) << 2, LITTLE_ENDIAN), cy = tView.getFloat32((base + 7) << 2, LITTLE_ENDIAN), cz = tView.getFloat32((base + 8) << 2, LITTLE_ENDIAN);
      const ab = edgeSide(ax, az, bx, bz, cu, cv), bc = edgeSide(bx, bz, cx, cz, cu, cv);
      if (ab === 0 || ab !== bc || bc !== edgeSide(cx, cz, ax, az, cu, cv)) continue;
      // the plane's height on the line: each corner weighted by the plan area the line cuts off opposite it
      const wa = (cx - bx) * (cv - bz) - (cz - bz) * (cu - bx);
      const wb = (ax - cx) * (cv - cz) - (az - cz) * (cu - cx);
      const wc = (bx - ax) * (cv - az) - (bz - az) * (cu - ax);
      met.push((wa * ay + wb * by + wc * cy) / (wa + wb + wc));
    }
    if (met.length === 0) continue;
    met.sort((x, y) => x - y);
    const bits: number[] = [];
    for (let k = 0; k < met.length; k++) {
      _f32[0] = held(met[k], k, met.length);
      bits.push(held(_u32[0], 0, 1));
    }
    runs.set(key, bits);
  }
  const crossings = intTable(runs);
  return { crossings, heights: new Float32Array(crossings.items.buffer, crossings.items.byteOffset, crossings.items.length) };
}

/** A tree's shape: its scan, stood at a scale (over the scan's own size) and turned about its foot. */
export interface TreeShape {
  readonly scan: ScanModel;
  readonly scale: number;
  readonly turn: number;
  /** Units per scan metre (scale x METRE), and the turn's cosine and sine. */
  readonly k: number;
  readonly cos: number;
  readonly sin: number;
  /** The bark's footprint and the contact grid's reach in plan, from the foot (units). */
  readonly footprint: number;
  readonly ground: number;
}

/**
 * A hash cube index lies in [-HASH_BIAS, HASH_BIAS): 10.24 scan metres either way of the foot. A mesh
 * keeps WOOD_REACH inside that (HASH_REACH), so every cube a search within WOOD_REACH of it reads is in range.
 */
export const HASH_BIAS = 512;
/** How far from its foot a scan's mesh may reach along each axis (scan metres): 10.12. */
export const HASH_REACH = (HASH_BIAS - Math.ceil(WOOD_REACH / HASH_CELL)) * HASH_CELL;

/**
 * A triangle hash cube's own key: its three indices, each offset into [0, 2 HASH_BIAS), as the digits
 * of one integer under 2^30, which the engine holds as a small integer: a query makes up to 27 keys,
 * and a key past that range would be a number allocated on the heap each time.
 */
export const hashKey = (i: number, j: number, k: number): number => ((i + HASH_BIAS) * 2 * HASH_BIAS + (j + HASH_BIAS)) * 2 * HASH_BIAS + (k + HASH_BIAS);

/**
 * A scan's contact data from its trunk mesh.
 *
 * Args:
 *   id (string): the scan's name.
 *   mesh (TrunkMesh): its trunk, in metres, its foot at the origin and y up.
 *
 * Returns:
 *   ScanModel: its grids, hash and bounds.
 */
export function buildScan(id: string, mesh: TrunkMesh): ScanModel {
  const p = mesh.positions, ix = mesh.indices, nTri = ix.length / 3;
  const pView = new DataView(p.buffer, p.byteOffset, p.byteLength);
  const iView = new DataView(ix.buffer, ix.byteOffset, ix.byteLength);
  const tris = new Float32Array(nTri * 9);
  const normals = new Float32Array(nTri * 3);
  let lo0 = Infinity, lo1 = Infinity, lo2 = Infinity;
  let hi0 = -Infinity, hi1 = -Infinity, hi2 = -Infinity;
  let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
  const low: number[] = [];
  for (let t = 0; t < nTri; t++) {
    const ti = t * 3, tb = t * 9;
    const va = iView.getUint32(ti << 2, LITTLE_ENDIAN) * 3;
    const vb = iView.getUint32((ti + 1) << 2, LITTLE_ENDIAN) * 3;
    const vc = iView.getUint32((ti + 2) << 2, LITTLE_ENDIAN) * 3;
    const ax = pView.getFloat32(va << 2, LITTLE_ENDIAN), ay = pView.getFloat32((va + 1) << 2, LITTLE_ENDIAN), az = pView.getFloat32((va + 2) << 2, LITTLE_ENDIAN);
    const bx = pView.getFloat32(vb << 2, LITTLE_ENDIAN), by = pView.getFloat32((vb + 1) << 2, LITTLE_ENDIAN), bz = pView.getFloat32((vb + 2) << 2, LITTLE_ENDIAN);
    const cx = pView.getFloat32(vc << 2, LITTLE_ENDIAN), cy = pView.getFloat32((vc + 1) << 2, LITTLE_ENDIAN), cz = pView.getFloat32((vc + 2) << 2, LITTLE_ENDIAN);
    tris[tb] = ax; tris[tb + 1] = ay; tris[tb + 2] = az;
    tris[tb + 3] = bx; tris[tb + 4] = by; tris[tb + 5] = bz;
    tris[tb + 6] = cx; tris[tb + 7] = cy; tris[tb + 8] = cz;
    const minX = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx);
    const maxX = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx);
    const minY = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy);
    const maxY = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
    const minZ = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
    const maxZ = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
    if (minX < lo0) lo0 = minX; if (maxX > hi0) hi0 = maxX;
    if (minY < lo1) lo1 = minY; if (maxY > hi1) hi1 = maxY;
    if (minZ < lo2) lo2 = minZ; if (maxZ > hi2) hi2 = maxZ;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const wx = cx - ax, wy = cy - ay, wz = cz - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, len = Math.hypot(nx, ny, nz);
    if (len > 0) { normals[ti] = nx / len; normals[ti + 1] = ny / len; normals[ti + 2] = nz / len; }
    if (minY < CONTACT_CAP) {
      low.push(t);
      if (minX < lx0) lx0 = minX; if (maxX > lx1) lx1 = maxX;
      if (minZ < lz0) lz0 = minZ; if (maxZ > lz1) lz1 = maxZ;
    }
  }
  const lo: [number, number, number] = [lo0, lo1, lo2], hi: [number, number, number] = [hi0, hi1, hi2];
  // the contact grid: a square round the low bark and its margin
  const ox = Math.min(lx0, lz0) - GRID_MARGIN, oz = ox, n = Math.ceil((Math.max(lx1, lz1) + GRID_MARGIN - ox) / GRID_RES);
  const lowTris = new Float32Array(low.length * 9);
  for (let q = 0; q < low.length; q++) {
    const t = held(low[q], q, low.length) * 9;
    lowTris.set(tris.subarray(t, t + 9), q * 9);
  }
  const centre = rasterTop(lowTris, ox, oz, n, GRID_RES), edges = new Float32Array(n * n).fill(NONE);
  raiseEdges(lowTris, ox, oz, n, GRID_RES, edges);
  const size = n * n;
  const wall = new Uint8Array(size), bark = new Uint8Array(size);
  const steep = Math.fround(ROOT_SLOPE_MAX * GRID_RES), upright = Math.fround(ROOT_SLOPE_MAX * GRID_RES * Math.SQRT1_2);
  const soil = new Float32Array(size);
  const cView = new DataView(centre.buffer), eView = new DataView(edges.buffer), sView = new DataView(soil.buffer);
  for (let k = 0; k < size; k++) {
    const c = cView.getFloat32(k << 2, LITTLE_ENDIAN);
    soil[k] = c > 0 ? c : 0;
  }
  let footprint = 0;
  for (let k = 0; k < size; k++) {
    const h = sView.getFloat32(k << 2, LITTLE_ENDIAN), e = eView.getFloat32(k << 2, LITTLE_ENDIAN);
    if (h <= 0 && e <= 0) continue;
    bark[k] = 1;
    const sx = Math.max(Math.abs(h - sView.getFloat32((k - 1) << 2, LITTLE_ENDIAN)), Math.abs(h - sView.getFloat32((k + 1) << 2, LITTLE_ENDIAN)));
    const sz = Math.max(Math.abs(h - sView.getFloat32((k - n) << 2, LITTLE_ENDIAN)), Math.abs(h - sView.getFloat32((k + n) << 2, LITTLE_ENDIAN)));
    wall[k] = (h > CONTACT_CAP || e > CONTACT_CAP || Math.hypot(sx, sz) > steep || e - h > upright) ? 1 : 0;
    const i = k % n, j = (k - i) / n;
    const d = Math.hypot(ox + (i + 0.5) * GRID_RES, oz + (j + 0.5) * GRID_RES);
    if (d > footprint) footprint = d;
  }
  enclose(bark, wall, n);
  // the cubes' triangles by key, and each column's middle and triangles by columnKey
  const hash = new Map<number, number[]>(), columns = new Map<number, { readonly u: number; readonly v: number; readonly tris: number[] }>();
  const reachLim = Math.fround(HASH_REACH);
  if (Math.abs(lo0) >= reachLim || Math.abs(lo1) >= reachLim || Math.abs(lo2) >= reachLim
    || Math.abs(hi0) >= reachLim || Math.abs(hi1) >= reachLim || Math.abs(hi2) >= reachLim) {
    throw new RangeError(`TREE_SCAN_TOO_LARGE: ${id} reaches past ${HASH_REACH} m of its foot`);
  }
  const tView = new DataView(tris.buffer);
  const invCell = 1 / HASH_CELL;
  for (let t = 0; t < nTri; t++) {
    const tb = t * 9;
    const ax = tView.getFloat32(tb << 2, LITTLE_ENDIAN), ay = tView.getFloat32((tb + 1) << 2, LITTLE_ENDIAN), az = tView.getFloat32((tb + 2) << 2, LITTLE_ENDIAN);
    const bx = tView.getFloat32((tb + 3) << 2, LITTLE_ENDIAN), by = tView.getFloat32((tb + 4) << 2, LITTLE_ENDIAN), bz = tView.getFloat32((tb + 5) << 2, LITTLE_ENDIAN);
    const cx = tView.getFloat32((tb + 6) << 2, LITTLE_ENDIAN), cy = tView.getFloat32((tb + 7) << 2, LITTLE_ENDIAN), cz = tView.getFloat32((tb + 8) << 2, LITTLE_ENDIAN);
    const i0 = Math.floor(Math.min(ax, bx, cx) * invCell), i1 = Math.floor(Math.max(ax, bx, cx) * invCell);
    const j0 = Math.floor(Math.min(ay, by, cy) * invCell), j1 = Math.floor(Math.max(ay, by, cy) * invCell);
    const k0 = Math.floor(Math.min(az, bz, cz) * invCell), k1 = Math.floor(Math.max(az, bz, cz) * invCell);
    for (let i = i0; i <= i1; i++) {
      for (let k = k0; k <= k1; k++) {
        const cKey = columnKey(i, k);
        const column = columns.get(cKey);
        if (column) column.tris.push(t); else columns.set(cKey, { u: Math.fround((i + 0.5) * HASH_CELL), v: Math.fround((k + 0.5) * HASH_CELL), tris: [t] });
        for (let j = j0; j <= j1; j++) {
          const hKey = hashKey(i, j, k);
          const list = hash.get(hKey);
          if (list) list.push(t); else hash.set(hKey, [t]);
        }
      }
    }
  }
  const free = new Uint8Array(size), floor = new Float32Array(size), woodCells = new Uint8Array(size);
  const wView = new DataView(wall.buffer);
  for (let k = 0; k < size; k++) {
    const open = wView.getUint8(k) === 0;
    free[k] = open ? 1 : 0;
    floor[k] = open ? cView.getFloat32(k << 2, LITTLE_ENDIAN) : NONE;
    woodCells[k] = eView.getFloat32(k << 2, LITTLE_ENDIAN) > NONE ? 1 : 0;
  }
  const corners = [[ox, oz], [ox + n * GRID_RES, oz], [ox, oz + n * GRID_RES], [ox + n * GRID_RES, oz + n * GRID_RES]] as const;
  enclose(woodCells, woodCells, n);
  const colArr = new Float32Array(columns.size * 2);
  let colPos = 0;
  for (const col of columns.values()) { colArr[colPos++] = col.u; colArr[colPos++] = col.v; }
  return { id, mesh, normals, ox, oz, n, floor, wallMarks: columnMarks(wall, n), barkMarks: columnMarks(bark, n), freeMarks: columnMarks(free, n), woodCells, footprint,
    ground: Math.max(...corners.map(([cx, cz]) => Math.hypot(cx, cz))), lo, hi,
    hash: intTable(hash), corners: tris, spheres: boundingSpheres(tris), columns: colArr,
    ...columnCrossings(tris, columns) };
}

/**
 * Each triangle's bounding sphere: the mean of its corners and the distance to the farthest of them.
 *
 * Args:
 *   tris (Float32Array): the triangles' corners, 9 floats a triangle.
 *
 * Returns:
 *   Float64Array: centre x, y, z and radius, 4 a triangle.
 */
export function boundingSpheres(tris: Float32Array): Float64Array {
  const nTri = tris.length / 9;
  const out = new Float64Array(nTri * 4);
  const tView = new DataView(tris.buffer, tris.byteOffset, tris.byteLength);
  for (let t = 0; t < nTri; t++) {
    const b = t * 9, o = t * 4;
    const ax = tView.getFloat32(b << 2, LITTLE_ENDIAN), ay = tView.getFloat32((b + 1) << 2, LITTLE_ENDIAN), az = tView.getFloat32((b + 2) << 2, LITTLE_ENDIAN);
    const bx = tView.getFloat32((b + 3) << 2, LITTLE_ENDIAN), by = tView.getFloat32((b + 4) << 2, LITTLE_ENDIAN), bz = tView.getFloat32((b + 5) << 2, LITTLE_ENDIAN);
    const cx = tView.getFloat32((b + 6) << 2, LITTLE_ENDIAN), cy = tView.getFloat32((b + 7) << 2, LITTLE_ENDIAN), cz = tView.getFloat32((b + 8) << 2, LITTLE_ENDIAN);
    const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
    const ra = Math.hypot(ax - mx, ay - my, az - mz);
    const rb = Math.hypot(bx - mx, by - my, bz - mz);
    const rc = Math.hypot(cx - mx, cy - my, cz - mz);
    out[o] = mx; out[o + 1] = my; out[o + 2] = mz;
    out[o + 3] = ra > rb ? (ra > rc ? ra : rc) : (rb > rc ? rb : rc);
  }
  return out;
}

/**
 * A tree's shape: a scan at a scale and turn.
 *
 * Args:
 *   scan (ScanModel): its trunk.
 *   scale (number): over the scan's own size.
 *   turn (number): about the foot, radians, counter-clockwise seen from above.
 *
 * Returns:
 *   TreeShape: the shape.
 */
export function standTree(scan: ScanModel, scale: number, turn: number): TreeShape {
  const k = scale * METRE;
  return { scan, scale, turn, k, cos: Math.cos(turn), sin: Math.sin(turn), footprint: scan.footprint * k, ground: scan.ground * k };
}

/** The scan's (u, v), in metres, under a point (x, z) given in units from the tree's foot. */
export const toScan =(s: TreeShape, x: number, z: number, out: { u: number; v: number }): { u: number; v: number } => {
  out.u = (s.cos * x + s.sin * z) / s.k;
  out.v = (-s.sin * x + s.cos * z) / s.k;
  return out;
};

/**
 * A scan point in metres as units from the tree's foot.
 *
 * Args:
 *   s (TreeShape): the tree.
 *   u, y, v (number): the scan point.
 *   out ({x, y, z}): written.
 *
 * Returns:
 *   {x, y, z}: out.
 */
export function fromScan(s: TreeShape, u: number, y: number, v: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  planFromScan(s, u, v, out);
  out.y = y * s.k;
  return out;
}

/** A scan point (u, v) in metres as units from the tree's foot in plan, for what is judged in plan alone. */
export const planFromScan = (s: TreeShape, u: number, v: number, out: { x: number; z: number }): { x: number; z: number } => {
  out.x = (s.cos * u - s.sin * v) * s.k;
  out.z = (s.sin * u + s.cos * v) * s.k;
  return out;
};

/** Scratch for the queries below, written before each read. */
const _uv = { u: NaN, v: NaN };
const _p = { x: NaN, z: NaN };
const _square = newSquareHit();

/**
 * The bark a foot stands on at (x, z), units from the foot: the walkable bark's height above the
 * foot, negative where it runs under the foot's soil, sampled from the floor grid (never above
 * CONTACT_CAP, since bark above it is wall), or -Infinity where there is no walkable bark under the
 * point. The layout stands a foot on the higher of this and the soil.
 */
export function barkTop(s: TreeShape, x: number, z: number): number {
  const { u, v } = toScan(s, x, z, _uv), m = s.scan;
  const h = sample(m.floor, m.ox, m.oz, m.n, GRID_RES, u, v);
  return h > NONE ? h * s.k : -Infinity;
}

/** The contact grid's cell in column i and row j, or -1 off the grid. */
function cellAt(m: ScanModel, i: number, j: number): number {
  return i < 0 || j < 0 || i >= m.n || j >= m.n ? -1 : j * m.n + i;
}

/** The contact grid's cell holding scan point (u, v), or -1 off the grid. */
function cellIndex(m: ScanModel, u: number, v: number): number {
  return cellAt(m, Math.floor((u - m.ox) / GRID_RES), Math.floor((v - m.oz) / GRID_RES));
}

/**
 * Whether wood could lie within |whisker| units of (x, y, z), units from the foot (y above it): always
 * where that reaches above CONTACT_CAP, and under it only where a cell of woodCells comes within
 * |whisker| of the point in plan. The wood round a point ends below it at a triangle over that very
 * point and lower than it, so one under the cap, which covers the point's cell in plan; or it runs down
 * out of the trunk's open base, inside the ring of such cells round it, which woodCells fills. Off the
 * contact grid no triangle under the cap lies.
 */
export function mayHoldWood(s: TreeShape, x: number, y: number, z: number, whisker: number): boolean {
  const w = Math.abs(whisker) / s.k;
  if (y / s.k + w > CONTACT_CAP) return true;
  const { u, v } = toScan(s, x, z, _uv), m = s.scan;
  // the cells the square of side 2w round the point meets, those on the grid
  const i0 = Math.floor((u - w - m.ox) / GRID_RES), i1 = Math.floor((u + w - m.ox) / GRID_RES);
  const j0 = Math.floor((v - w - m.oz) / GRID_RES), j1 = Math.floor((v + w - m.oz) / GRID_RES);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const k = cellAt(m, i, j);
      if (k !== -1 && held(m.woodCells[k], k, m.woodCells.length) === 1) return true;
    }
  }
  return false;
}

/**
 * The nearest wall to (x, z), units from the foot: the squares of the cells of bark too tall or too
 * steep to stand on (steep), or of all the bark (not steep). Outside them, hit holds the wall's point
 * nearest, the exact distance to it and the normal from it toward the point. Inside a wall (steep),
 * the distance is negative, how far in, and hit holds the nearest point of a cell that is not a wall
 * and the normal from the point toward it, so a point pushed along the normal by (clearance - dist)
 * comes out of the wall. On the footprint (not steep), and on a wall's very edge, the distance is 0
 * and the normal +x, no direction being toward the point. The distance is that to a set of squares,
 * or to the edge of one, so two points on the contact grid t apart read distances at most t apart
 * (nearestSquare). Off the grid there is no reading at all: hit is left alone, dist Infinity, there
 * and where there is no wall, so the bound holds only between points on the grid, whose margin keeps
 * every wall 30 to 37 units from its edge. Of walls exactly as near,
 * the one hit already holds is kept.
 *
 * Args:
 *   s (TreeShape): the tree.
 *   x, z (number): the point.
 *   steep (boolean): walls only, or the whole footprint.
 *   hit (WallHit): written when this wall is nearer than what it holds.
 *
 * Raises:
 *   RangeError: TREE_NO_FREE_CELL inside a wall of a scan that is wall in every cell.
 */
export function nearestWall(s: TreeShape, x: number, z: number, steep: boolean, hit: WallHit): void {
  const { u, v } = toScan(s, x, z, _uv), m = s.scan, k = cellIndex(m, u, v);
  if (k === -1) return;
  const inside = steep && isMarked(m.wallMarks, m.n, k), marks = inside ? m.freeMarks : steep ? m.wallMarks : m.barkMarks;
  nearestSquare(marks, m.n, (u - m.ox) / GRID_RES, (v - m.oz) / GRID_RES, _square);
  if (_square.d === Infinity && inside) throw new RangeError(`TREE_NO_FREE_CELL: scan ${m.id} is wall in every cell`);
  const depth = _square.d * GRID_RES * s.k, dist = inside ? -depth : depth;
  if (dist >= hit.dist) return;
  planFromScan(s, m.ox + _square.x * GRID_RES, m.oz + _square.z * GRID_RES, _p);
  hit.dist = dist;
  hit.x = _p.x; hit.z = _p.z;
  // from the wall toward the point outside it, from the point toward the way out inside; at no distance,
  // where the point is its own nearest and any direction is as good, +x
  const out = inside ? -1 : 1, dx = x - _p.x, dz = z - _p.z, d = Math.hypot(dx, dz), apart = _square.d > 0;
  hit.nx = apart ? (out * dx) / d : 1; hit.nz = apart ? (out * dz) / d : 0;
}

/**
 * How far ahead of a point, along a heading, a tree's foot can stand with every bark cell's square at
 * least `clear` from that point and from the line running back behind it, as nearestWall measures it.
 * Each square is taken as the disc round it, its middle and half its diagonal, so every point of it
 * keeps clear when the disc does; that stands the foot at most (sqrt 2 - 1) / 2 of a cell farther
 * ahead than the squares alone need. A disc of reach r within r of the line must lie at least
 * sqrt(r^2 - b^2) ahead, b its middle's distance off the line; one farther off is clear of all of it.
 *
 * Args:
 *   s (TreeShape): the tree.
 *   heading (number): the direction ahead, radians from +z towards +x.
 *   clear (number): how far every bark cell keeps from the point and the line behind it (units).
 *
 * Returns:
 *   number: the least distance ahead (units) at which the foot leaves every bark cell that clear.
 *
 * Raises:
 *   RangeError: TREE_NO_BARK when no bark cell lies within the cleared band of the line.
 */
export function standOff(s: TreeShape, heading: number, clear: number): number {
  const m = s.scan, fx = Math.sin(heading), fz = Math.cos(heading), reach = clear + GRID_RES * Math.SQRT1_2 * s.k;
  let ahead = -Infinity;
  for (let k = 0; k < m.n * m.n; k++) {
    if (!isMarked(m.barkMarks, m.n, k)) continue;
    planFromScan(s, m.ox + ((k % m.n) + 0.5) * GRID_RES, m.oz + (Math.floor(k / m.n) + 0.5) * GRID_RES, _p);
    const off = fz * _p.x - fx * _p.z;
    if (Math.abs(off) < reach) ahead = Math.max(ahead, Math.sqrt(reach * reach - off * off) - (fx * _p.x + fz * _p.z));
  }
  if (ahead === -Infinity) throw new RangeError(`TREE_NO_BARK: scan ${m.id} has no bark within ${clear} of the line`);
  return ahead;
}
