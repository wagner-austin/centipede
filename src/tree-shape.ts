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
 *   The head keeps off these as it does boulders. For each cell the nearest wall cell, and the nearest bark cell, are
 *   found exactly by a separable distance transform (nearestMarked), so a nearest wall is read in
 *   constant time.
 * - the plan middle of every column of HASH_CELL cubes the triangles reach, which the wood's coarse
 *   grid is laid from.
 */
import { NONE, raiseEdges, rasterTop } from "./grid.js";
import type { TrunkMesh } from "./tree-scan.js";
import { at, held } from "./util.js";

/**
 * Bark that starts above this is never floor (scan metres; about 40 units at the scale drawn). It is a
 * float32, the precision of the mesh and the grids it is compared with, so a vertex can stand at it.
 */
export const CONTACT_CAP = Math.fround(0.075);
/** The steepest bark a foot is set on, measured walking (tests/browser/root-slope.test.ts): 20 degrees. */
export const ROOT_SLOPE_MAX = 0.36;
/** The contact grid's cell (scan metres; about 1.1 units at the scale drawn). */
export const GRID_RES = 0.002;
/** How far the contact grid reaches past the low bark (scan metres; about 32 units). */
const GRID_MARGIN = 0.06;
/** The triangle hash's cube (scan metres): a signed distance is found within this. */
export const HASH_CELL = 0.02;

/** A scan's contact data, in its own metres. */
export interface ScanModel {
  readonly id: string;
  readonly mesh: TrunkMesh;
  /** Each triangle's unit face normal, 3 floats a triangle. */
  readonly normals: Float32Array;
  /** The grid's corner, cells per side and the grids: top height, nearest wall cell, nearest bark cell (-1 for none). */
  readonly ox: number;
  readonly oz: number;
  readonly n: number;
  /** What a foot stands on: a walkable bark cell's top above the foot (below it where the bark runs under the foot's soil), NONE on the soil and on a wall. */
  readonly floor: Float32Array;
  readonly wallSite: Int32Array;
  readonly barkSite: Int32Array;
  /** Each cell's nearest cell that is not a wall, which a point inside a wall is pushed out to. */
  readonly freeSite: Int32Array;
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
  /** The plan middle (u, v) of every column of cubes holding a triangle, two floats a column. */
  readonly columns: Float32Array;
}

/**
 * A hash cube index lies in [-HASH_BIAS, HASH_BIAS): 10.24 scan metres either way of the foot. A mesh
 * keeps a cube inside that (HASH_REACH), so every cube a search within HASH_CELL of it reads is in range.
 */
export const HASH_BIAS = 512;
/** How far from its foot a scan's mesh may reach along each axis (scan metres): 10.22. */
export const HASH_REACH = (HASH_BIAS - 1) * HASH_CELL;

/**
 * A triangle hash cube's own key: its three indices, each offset into [0, 2 HASH_BIAS), as the digits
 * of one integer under 2^30, which the engine holds as a small integer: a query makes up to 27 keys,
 * and a key past that range would be a number allocated on the heap each time.
 */
export const hashKey = (i: number, j: number, k: number): number => ((i + HASH_BIAS) * 2 * HASH_BIAS + (j + HASH_BIAS)) * 2 * HASH_BIAS + (k + HASH_BIAS);

/**
 * For each cell of an n x n mask, the nearest marked cell, exactly, and of equally near marked cells
 * the smallest index (a brute-force search agrees cell for cell, tests/tree-shape.test.ts). It is the
 * separable transform of Felzenszwalb and Huttenlocher (Distance Transforms of Sampled Functions,
 * Theory of Computing 8, 2012), a few steps a cell: a contact grid is some 260 cells a side, every scan
 * finds three of these, and an eight-neighbour sweep took ten neighbour reads a cell, most of a scan's
 * build.
 *
 * First each cell takes the nearest marked row of its own column, of two as near the upper, whose
 * index is the smaller. Then along each row the squared distance from cell i to column q's marked cell
 * is (i - q)^2 + f(q), f(q) the square of its rows apart: a parabola in i, all of one shape, so any two
 * are level at one i and the lower envelope of a row's parabolas is each cell's nearest. The envelope
 * keeps a parabola that only touches it, level there with its neighbours, so all the marked cells as
 * near a cell stand together in it, and the cell takes the smallest index of them. The meeting points
 * are quotients of integers under 2^53, so two that are equal compare equal and two that are not differ
 * by far more than a double's rounding.
 *
 * Args:
 *   mask (Uint8Array): 1 where a cell is marked.
 *   n (number): cells per side.
 *
 * Returns:
 *   Int32Array: each cell's nearest marked cell's index, or -1 when none is marked.
 */
export function nearestMarked(mask: Uint8Array, n: number): Int32Array {
  // each cell's nearest marked row in its column, or -1: down the column the last marked above, then up
  // it the next marked below where that is strictly nearer
  const row = new Int32Array(n * n);
  for (let i = 0; i < n; i++) {
    let above = -1, below = -1;
    for (let j = 0; j < n; j++) {
      const k = j * n + i;
      if (held(mask[k], k, mask.length) === 1) above = j;
      row[k] = above;
    }
    for (let j = n - 1; j >= 0; j--) {
      const k = j * n + i, up = held(row[k], k, row.length);
      if (up === j) below = j;
      else if (below !== -1 && (up === -1 || below - j < j - up)) row[k] = below;
    }
  }
  const site = new Int32Array(n * n).fill(-1);
  for (let j = n - 1; j >= 0; j--) {
    // column q's parabola is level with column p's at i = (lift(q) - lift(p)) / 2 (q - p), for p < q
    // column q's nearest marked row, as the column pass left it
    const marked = (q: number): number => { const k = j * n + q; return held(row[k], k, row.length); };
    const lift = (q: number): number => (j - marked(q)) ** 2 + q * q;
    const index = (q: number): number => marked(q) * n + q;
    // the columns of the envelope's parabolas in order, and where each starts, pushed and popped together
    const v: number[] = [], z: number[] = [];
    const column = (t: number): number => held(v[t], t, v.length), start = (t: number): number => held(z[t], t, z.length);
    for (let q = 0; q < n; q++) {
      if (marked(q) === -1) continue;
      // a parabola the new one is under from before its start is under it everywhere it was lowest
      let from = -Infinity;
      while (v.length > 0) {
        const last = v.length - 1, p = column(last), meet = (lift(q) - lift(p)) / (2 * (q - p));
        if (meet >= start(last)) { from = meet; break; }
        v.pop(); z.pop();
      }
      v.push(q); z.push(from);
    }
    if (v.length === 0) continue;
    // a start past the last parabola's, never reached
    z.push(Infinity);
    let e = 0;
    for (let i = 0; i < n; i++) {
      while (start(e + 1) < i) e++;
      // the parabolas that start at i are as low there as the one before them
      let best = index(column(e));
      for (let t = e + 1; start(t) === i; t++) best = Math.min(best, index(column(t)));
      site[j * n + i] = best;
    }
  }
  return site;
}

/**
 * Mark as bark and wall every cell no foot can walk to from the open soil. A trunk's walls are
 * upright, so in plan they cover only a ring round their own outline: the soil inside that ring is
 * the hollow of a closed solid, and a bulge's flat top ringed by steep cells is a ledge up the bark
 * that no foot reaches, neither of them floor. Every cell that cannot be reached from the grid's
 * edge, stepping between edge neighbours over cells that are not walls, is made bark and wall, so
 * whatever keeps off walls (steering, feelers, butterflies) keeps off it, and nothing stands on it.
 *
 * Args:
 *   bark (Uint8Array): 1 where a cell is bark; written.
 *   wall (Uint8Array): 1 where a cell is a wall; written.
 *   n (number): cells per side.
 */
export function enclose(bark: Uint8Array, wall: Uint8Array, n: number): void {
  // the grid as rows, so a cell or a row off its edge reads as none and no bound is checked
  const walls = Array.from({ length: n }, (_, j) => wall.slice(j * n, j * n + n));
  // the cells still to spread from, k = j n + i: each is marked outside as it enters, so enters once,
  // and the n * n slots hold them all (a cell entering twice is refused, by TypedArray.set's RangeError)
  const outside = Array.from({ length: n }, () => new Uint8Array(n)), stack = new Int32Array(n * n);
  let top = 0;
  const reach = (i: number, j: number): void => {
    if (walls[j]?.[i] === 0 && outside[j]?.[i] === 0) { at(outside, j)[i] = 1; stack.set([j * n + i], top++); }
  };
  // a cell with a side on the grid's edge has the open soil beyond it
  const edge = (i: number, j: number): boolean =>
    walls[j]?.[i - 1] === undefined || walls[j]?.[i + 1] === undefined || walls[j - 1] === undefined || walls[j + 1] === undefined;
  for (const [j, row] of walls.entries()) for (const i of row.keys()) if (edge(i, j)) reach(i, j);
  while (top > 0) {
    top--;
    const c = held(stack[top], top, stack.length), i = c % n, j = Math.floor(c / n);
    reach(i - 1, j); reach(i + 1, j); reach(i, j - 1); reach(i, j + 1);
  }
  for (const [j, row] of outside.entries()) for (const [i, o] of row.entries()) if (o !== 1) { bark[j * n + i] = 1; wall[j * n + i] = 1; }
}

/**
 * The integers from a to b, both included, for a no more than b: counted out before they are walked, so
 * the walk ends however its bounds are read.
 */
const span = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, d) => a + d);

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
  // each triangle's three corners, x y z each, in the order its indices name them
  const tris = Float32Array.from({ length: ix.length * 3 }, (_, q) => at(p, at(ix, Math.floor(q / 3)) * 3 + (q % 3)));
  const normals = new Float32Array(nTri * 3);
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
  const low: number[] = [];
  for (let t = 0; t < nTri; t++) {
    let minY = Infinity;
    for (let c = 0; c < 3; c++) {
      const v = at(ix, t * 3 + c);
      for (let a = 0; a < 3; a++) { const x = at(p, v * 3 + a); lo[a] = Math.min(at(lo, a), x); hi[a] = Math.max(at(hi, a), x); }
      minY = Math.min(minY, at(p, v * 3 + 1));
    }
    const ax = at(tris, t * 9), ay = at(tris, t * 9 + 1), az = at(tris, t * 9 + 2);
    const ux = at(tris, t * 9 + 3) - ax, uy = at(tris, t * 9 + 4) - ay, uz = at(tris, t * 9 + 5) - az;
    const wx = at(tris, t * 9 + 6) - ax, wy = at(tris, t * 9 + 7) - ay, wz = at(tris, t * 9 + 8) - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, len = Math.hypot(nx, ny, nz);
    if (len > 0) { normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len; }
    if (minY < CONTACT_CAP) {
      low.push(t);
      const xs = [at(tris, t * 9), at(tris, t * 9 + 3), at(tris, t * 9 + 6)], zs = [at(tris, t * 9 + 2), at(tris, t * 9 + 5), at(tris, t * 9 + 8)];
      lx0 = Math.min(lx0, ...xs); lx1 = Math.max(lx1, ...xs); lz0 = Math.min(lz0, ...zs); lz1 = Math.max(lz1, ...zs);
    }
  }
  // the contact grid: a square round the low bark and its margin
  const ox = Math.min(lx0, lz0) - GRID_MARGIN, oz = ox, n = Math.ceil((Math.max(lx1, lz1) + GRID_MARGIN - ox) / GRID_RES);
  const lowTris = new Float32Array(low.length * 9);
  low.forEach((t, q) => { lowTris.set(tris.subarray(t * 9, t * 9 + 9), q * 9); });
  // what a foot stands on: the highest bark over each cell centre, above the soil. Upright bark covers no
  // centre in plan, so the highest point of every edge through each cell is found too: on bark a foot
  // can stand on, an edge stands at most ROOT_SLOPE_MAX times half the cell's diagonal above the centre,
  // and bark rising more than that inside a cell is a wall there. Without it the trunk's wall ring has
  // gaps a foot could walk into the hollow by.
  const centre = rasterTop(lowTris, ox, oz, n, GRID_RES), edges = new Float32Array(n * n).fill(NONE);
  raiseEdges(lowTris, ox, oz, n, GRID_RES, edges);
  const wall = new Uint8Array(n * n), bark = new Uint8Array(n * n);
  // the rises past which bark is a wall, as float32s like the grids' heights so a rise can be exactly
  // one: ROOT_SLOPE_MAX over a cell to its neighbour, and over half a cell's diagonal inside it
  const steep = Math.fround(ROOT_SLOPE_MAX * GRID_RES), upright = Math.fround(ROOT_SLOPE_MAX * GRID_RES * Math.SQRT1_2);
  // each cell's height above the foot's soil, for judging walls: bark under that level is judged as
  // level with it, since the soil round a trunk lies within a fraction of a unit of the foot's
  // (tree-layout.ts's BURIED) and no wall stands under the soil. The margin keeps all bark GRID_MARGIN
  // from the grid's edge, so every bark cell's four neighbours are in its row and the rows beside it
  const soil = new Float32Array(n * n);
  for (const [k, c] of centre.entries()) soil[k] = Math.max(0, c);
  let footprint = 0;
  const soilAt = (c: number): number => held(soil[c], c, soil.length);
  for (const [k, h] of soil.entries()) {
    const e = held(edges[k], k, edges.length);
    if (h <= 0 && e <= 0) continue;
    bark[k] = 1;
    // the slope is the steepest rise to a neighbour along x and along z, together
    const sx = Math.max(Math.abs(h - soilAt(k - 1)), Math.abs(h - soilAt(k + 1)));
    const sz = Math.max(Math.abs(h - soilAt(k - n)), Math.abs(h - soilAt(k + n)));
    wall[k] = Number(Math.max(h, e) > CONTACT_CAP || Math.hypot(sx, sz) > steep || e - h > upright);
    footprint = Math.max(footprint, Math.hypot(ox + ((k % n) + 0.5) * GRID_RES, oz + (Math.floor(k / n) + 0.5) * GRID_RES));
  }
  enclose(bark, wall, n);
  // each column's middle by its plan cube, "i k"
  const columns = new Map<string, readonly [number, number]>();
  // the corners are float32s, and none lies in [10.22, fround(10.22)): the float32 at or past the reach
  // is the first refused, and the one before it the last taken
  if ([...lo, ...hi].some(q => Math.abs(q) >= Math.fround(HASH_REACH))) throw new RangeError(`TREE_SCAN_TOO_LARGE: ${id} reaches past ${HASH_REACH} m of its foot`);
  for (let t = 0; t < nTri; t++) {
    const cell = (a: number, f: (q: number, r: number, s: number) => number): number =>
      Math.floor(f(at(tris, t * 9 + a), at(tris, t * 9 + 3 + a), at(tris, t * 9 + 6 + a)) / HASH_CELL);
    for (const i of span(cell(0, Math.min), cell(0, Math.max))) for (const k of span(cell(2, Math.min), cell(2, Math.max))) {
      columns.set(`${i} ${k}`, [(i + 0.5) * HASH_CELL, (k + 0.5) * HASH_CELL]);
    }
  }
  // the floor is the walkable bark's top at its own height, below the foot's soil too: the tree stands
  // where the soil may lie lower than at its foot, and the bark runs on down into it, so a foot steps
  // from the soil onto the bark where the two meet. A wall is no floor, and neither is bare soil: the
  // soil beside a trunk is sampled from the soil, never raised to the wall's top. A triangle meets a
  // cell in plan only by covering its centre, by an edge through it, or by lying wholly inside it, edges
  // and all; and what those cells ring round is a trunk's open base seen from above, the wood over it
  const free = new Uint8Array(n * n), floor = new Float32Array(n * n), woodCells = new Uint8Array(n * n);
  for (const [k, w] of wall.entries()) {
    const open = w === 0, c = held(centre[k], k, centre.length);
    free[k] = Number(open);
    floor[k] = open ? c : NONE;
    woodCells[k] = Number(c > NONE || held(edges[k], k, edges.length) > NONE);
  }
  const corners = [[ox, oz], [ox + n * GRID_RES, oz], [ox, oz + n * GRID_RES], [ox + n * GRID_RES, oz + n * GRID_RES]] as const;
  enclose(woodCells, woodCells, n);
  return { id, mesh, normals, ox, oz, n, floor, wallSite: nearestMarked(wall, n), barkSite: nearestMarked(bark, n), freeSite: nearestMarked(free, n), woodCells, footprint,
    ground: Math.max(...corners.map(([cx, cz]) => Math.hypot(cx, cz))), lo, hi,
    columns: Float32Array.from([...columns.values()].flat()) };
}
