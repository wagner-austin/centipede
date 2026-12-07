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
import { intTable, type IntTable } from "./int-table.js";
import type { TrunkMesh } from "./tree-scan.js";
import { held } from "./util.js";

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
  for (const [key, c] of columns) {
    const met: number[] = [];
    for (const t of c.tris) {
      const q = (corner: number, axis: number): number => held(tris[t * 9 + corner * 3 + axis], t * 9 + corner * 3 + axis, tris.length);
      const ab = edgeSide(q(0, 0), q(0, 2), q(1, 0), q(1, 2), c.u, c.v), bc = edgeSide(q(1, 0), q(1, 2), q(2, 0), q(2, 2), c.u, c.v);
      if (ab === 0 || ab !== bc || bc !== edgeSide(q(2, 0), q(2, 2), q(0, 0), q(0, 2), c.u, c.v)) continue;
      // the plane's height on the line: each corner weighted by the plan area the line cuts off opposite it
      const wa = (q(2, 0) - q(1, 0)) * (c.v - q(1, 2)) - (q(2, 2) - q(1, 2)) * (c.u - q(1, 0));
      const wb = (q(0, 0) - q(2, 0)) * (c.v - q(2, 2)) - (q(0, 2) - q(2, 2)) * (c.u - q(2, 0));
      const wc = (q(1, 0) - q(0, 0)) * (c.v - q(0, 2)) - (q(1, 2) - q(0, 2)) * (c.u - q(0, 0));
      met.push((wa * q(0, 1) + wb * q(1, 1) + wc * q(2, 1)) / (wa + wb + wc));
    }
    if (met.length === 0) continue;
    met.sort((x, y) => x - y);
    runs.set(key, Array.from(new Uint32Array(Float32Array.from(met).buffer)));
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
/** How far from its foot a scan's mesh may reach along each axis (scan metres): 10.14. */
export const HASH_REACH = (HASH_BIAS - Math.ceil(WOOD_REACH / HASH_CELL)) * HASH_CELL;

/**
 * A triangle hash cube's own key: its three indices, each offset into [0, 2 HASH_BIAS), as the digits
 * of one integer under 2^30, which the engine holds as a small integer: a query makes up to 27 keys,
 * and a key past that range would be a number allocated on the heap each time.
 */
export const hashKey = (i: number, j: number, k: number): number => ((i + HASH_BIAS) * 2 * HASH_BIAS + (j + HASH_BIAS)) * 2 * HASH_BIAS + (k + HASH_BIAS);

/**
 * Along each column of an n x n mask (cell k = j n + i, column i, row j), the marked rows nearest each
 * cell: before[k] the last marked row at or before j, after[k] the first at or after it, -1 for none.
 */
export interface ColumnMarks {
  readonly before: Int32Array;
  readonly after: Int32Array;
}

/**
 * A mask's ColumnMarks: down each column the last marked row seen, then up it the next.
 *
 * Args:
 *   mask (Uint8Array): 1 where a cell is marked.
 *   n (number): cells per side.
 *
 * Returns:
 *   ColumnMarks: each cell's nearest marked rows in its column.
 */
export function columnMarks(mask: Uint8Array, n: number): ColumnMarks {
  const before = new Int32Array(n * n), after = new Int32Array(n * n);
  const marked = (k: number): boolean => held(mask[k], k, mask.length) === 1;
  for (let i = 0; i < n; i++) {
    let last = -1, next = -1;
    for (let j = 0; j < n; j++) { const k = j * n + i; if (marked(k)) last = j; before[k] = last; }
    for (let j = n - 1; j >= 0; j--) { const k = j * n + i; if (marked(k)) next = j; after[k] = next; }
  }
  return { before, after };
}

/** Whether cell k is marked: its own row is the last marked at or before it in its column. */
export const isMarked = (marks: ColumnMarks, n: number, k: number): boolean => held(marks.before[k], k, marks.before.length) === Math.floor(k / n);

/**
 * The nearest marked cell's square to a point, in cell units: d the distance to it (0 on one), x and z
 * its point nearest, and columns how many of the mask's columns the search read.
 */
export interface SquareHit { d: number; x: number; z: number; columns: number }

/** A SquareHit holding no square yet: no point (read only once d is finite), no column read. */
export const newSquareHit = (): SquareHit => ({ d: Infinity, x: NaN, z: NaN, columns: 0 });

/** The square of cell (i, r), its gap in x to the point gx, taken into hit if nearer than what it holds. */
function consider(hit: SquareHit, i: number, r: number, x: number, z: number, gx: number): void {
  if (r === -1) return;
  const d = Math.hypot(gx, Math.max(0, r - z, z - r - 1));
  if (d < hit.d) { hit.d = d; hit.x = Math.min(Math.max(x, i), i + 1); hit.z = Math.min(Math.max(z, r), r + 1); }
}

/**
 * The exact distance from a point to the nearest marked cell's square, the square of cell (i, j)
 * covering [i, i + 1] x [j, j + 1]. Its square is d^2 = gx^2 + gz^2, gx and gz the point's gaps to the
 * square along x and along z, so in each column the nearest square is that of the marked row nearest
 * the point's own, the one before it or the one after (ColumnMarks). The point's column is read, then
 * the columns outward on each side, each side until a column lies at least as far off in x as the
 * nearest square found so far, since no square in it or beyond can be nearer. Of squares as near, the
 * first read is kept, and in a column the row before the point's comes first. Distance to a set, the
 * answer is 1-Lipschitz: two points t apart read distances at most t apart.
 *
 * Args:
 *   marks (ColumnMarks): the mask's.
 *   n (number): cells per side.
 *   x, z (number): the point, in cells from the grid's corner, within [0, n).
 *   hit (SquareHit): written and returned; d Infinity when nothing is marked.
 *
 * Returns:
 *   SquareHit: hit.
 */
export function nearestSquare(marks: ColumnMarks, n: number, x: number, z: number, hit: SquareHit): SquareHit {
  const j = Math.floor(z), i0 = Math.floor(x), { before, after } = marks;
  hit.d = Infinity; hit.columns = 0;
  for (const side of [-1, 1]) {
    // the point's column is read once, going left
    for (let i = side === -1 ? i0 : i0 + 1; i >= 0 && i < n; i += side) {
      const gx = Math.max(0, i - x, x - i - 1);
      if (gx >= hit.d) break;
      const k = j * n + i;
      hit.columns++;
      consider(hit, i, held(before[k], k, before.length), x, z, gx);
      consider(hit, i, held(after[k], k, after.length), x, z, gx);
    }
  }
  return hit;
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
    if (walls[j]?.[i] === 0 && outside[j]?.[i] === 0) { held(outside[j], j, n)[i] = 1; stack.set([j * n + i], top++); }
  };
  // a cell with a side on the grid's edge has the open soil beyond it
  const edge = (row: Uint8Array, i: number, j: number): boolean =>
    row[i - 1] === undefined || row[i + 1] === undefined || walls[j - 1] === undefined || walls[j + 1] === undefined;
  for (const [j, row] of walls.entries()) for (const i of row.keys()) if (edge(row, i, j)) reach(i, j);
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
  const position = (k: number): number => held(p[k], k, p.length), corner = (k: number): number => held(ix[k], k, ix.length);
  // each triangle's three corners, x y z each, in the order its indices name them
  const tris = Float32Array.from({ length: ix.length * 3 }, (_, q) => position(corner(Math.floor(q / 3)) * 3 + (q % 3)));
  const tri = (k: number): number => held(tris[k], k, tris.length);
  const normals = new Float32Array(nTri * 3);
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
  const low: number[] = [];
  for (let t = 0; t < nTri; t++) {
    let minY = Infinity;
    for (let c = 0; c < 3; c++) {
      const v = corner(t * 3 + c);
      for (let a = 0; a < 3; a++) { const x = position(v * 3 + a); lo[a] = Math.min(held(lo[a], a, lo.length), x); hi[a] = Math.max(held(hi[a], a, hi.length), x); }
      minY = Math.min(minY, position(v * 3 + 1));
    }
    const ax = tri(t * 9), ay = tri(t * 9 + 1), az = tri(t * 9 + 2);
    const ux = tri(t * 9 + 3) - ax, uy = tri(t * 9 + 4) - ay, uz = tri(t * 9 + 5) - az;
    const wx = tri(t * 9 + 6) - ax, wy = tri(t * 9 + 7) - ay, wz = tri(t * 9 + 8) - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, len = Math.hypot(nx, ny, nz);
    if (len > 0) { normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len; }
    if (minY < CONTACT_CAP) {
      low.push(t);
      const xs = [tri(t * 9), tri(t * 9 + 3), tri(t * 9 + 6)], zs = [tri(t * 9 + 2), tri(t * 9 + 5), tri(t * 9 + 8)];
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
  // the cubes' triangles by key, and each column's middle and triangles by columnKey
  const hash = new Map<number, number[]>(), columns = new Map<number, { readonly u: number; readonly v: number; readonly tris: number[] }>();
  // the corners are float32s: the float32 at or past HASH_REACH is the first refused, and the one
  // before it the last taken
  if ([...lo, ...hi].some(q => Math.abs(q) >= Math.fround(HASH_REACH))) throw new RangeError(`TREE_SCAN_TOO_LARGE: ${id} reaches past ${HASH_REACH} m of its foot`);
  for (let t = 0; t < nTri; t++) {
    const cell = (a: number, f: (q: number, r: number, s: number) => number): number =>
      Math.floor(f(tri(t * 9 + a), tri(t * 9 + 3 + a), tri(t * 9 + 6 + a)) / HASH_CELL);
    for (const i of span(cell(0, Math.min), cell(0, Math.max))) for (const k of span(cell(2, Math.min), cell(2, Math.max))) {
      const column = columns.get(columnKey(i, k));
      if (column) column.tris.push(t); else columns.set(columnKey(i, k), { u: Math.fround((i + 0.5) * HASH_CELL), v: Math.fround((k + 0.5) * HASH_CELL), tris: [t] });
      for (const j of span(cell(1, Math.min), cell(1, Math.max))) {
        const list = hash.get(hashKey(i, j, k));
        if (list) list.push(t); else hash.set(hashKey(i, j, k), [t]);
      }
    }
  }
  // the floor is the walkable bark's top at its own height, below the foot's soil too: the tree stands
  // where the soil may lie lower than at its foot, and the bark runs on down into it, so a foot steps
  // from the soil onto the bark where the two meet. A wall is no floor, and neither is bare soil: the
  // soil beside a trunk is sampled from the soil, never raised to the wall's top. A triangle meets a
  // cell in plan only by covering its centre, by an edge through it, or by lying wholly inside it, edges
  // and all; and what those cells ring round is a trunk's open base seen from above, the wood over it.
  // The cells its edges pass through (grid.ts's raiseEdges, both cells beside a corner it crosses
  // included) ring round every cell whose centre it covers with no gap between edge neighbours, and the
  // margin keeps them off the grid's edge, so enclose takes those cells in and the edges alone are read
  const free = new Uint8Array(n * n), floor = new Float32Array(n * n), woodCells = new Uint8Array(n * n);
  for (const [k, w] of wall.entries()) {
    const open = w === 0;
    free[k] = Number(open);
    floor[k] = open ? held(centre[k], k, centre.length) : NONE;
    woodCells[k] = Number(held(edges[k], k, edges.length) > NONE);
  }
  const corners = [[ox, oz], [ox + n * GRID_RES, oz], [ox, oz + n * GRID_RES], [ox + n * GRID_RES, oz + n * GRID_RES]] as const;
  enclose(woodCells, woodCells, n);
  return { id, mesh, normals, ox, oz, n, floor, wallMarks: columnMarks(wall, n), barkMarks: columnMarks(bark, n), freeMarks: columnMarks(free, n), woodCells, footprint,
    ground: Math.max(...corners.map(([cx, cz]) => Math.hypot(cx, cz))), lo, hi,
    hash: intTable(hash), corners: tris, spheres: boundingSpheres(tris), columns: Float32Array.from([...columns.values()].flatMap(c => [c.u, c.v])),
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
  const out = new Float64Array((tris.length / 9) * 4), corner = (k: number): number => held(tris[k], k, tris.length);
  for (let t = 0; t < tris.length / 9; t++) {
    const b = t * 9, c = [0, 1, 2].map(a => (corner(b + a) + corner(b + 3 + a) + corner(b + 6 + a)) / 3);
    const r = Math.max(...[0, 3, 6].map(q => Math.hypot(...c.map((m, a) => corner(b + q + a) - m))));
    out.set([...c, r], t * 4);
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
