/**
 * Column-wise nearest-mark indices, exact square-distance queries, and edge-flood enclosure for
 * binary contact grids (shared by tree-shape.ts and the off-main-thread scan worker).
 */
import { held } from "./held.js";

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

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
  const mView = new DataView(mask.buffer, mask.byteOffset, mask.byteLength);
  for (let i = 0; i < n; i++) {
    let last = -1, next = -1;
    for (let j = 0; j < n; j++) { const k = j * n + i; if (mView.getUint8(k) === 1) last = j; before[k] = last; }
    for (let j = n - 1; j >= 0; j--) { const k = j * n + i; if (mView.getUint8(k) === 1) next = j; after[k] = next; }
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
 * covering [i, i + 1] x [j, j + 1].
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
 * Mark as bark and wall every cell no foot can walk to from the open soil.
 *
 * Args:
 *   bark (Uint8Array): 1 where a cell is bark; written.
 *   wall (Uint8Array): 1 where a cell is a wall; written.
 *   n (number): cells per side.
 */
export function enclose(bark: Uint8Array, wall: Uint8Array, n: number): void {
  const size = n * n;
  const wView = new DataView(wall.buffer, wall.byteOffset, wall.byteLength);
  const outside = new Uint8Array(size), oView = new DataView(outside.buffer);
  const stack = new Int32Array(size), sView = new DataView(stack.buffer);
  let top = 0;
  const reach = (i: number, j: number): void => {
    const k = j * n + i;
    if (wView.getUint8(k) === 0 && oView.getUint8(k) === 0) { outside[k] = 1; stack[top++] = k; }
  };
  for (let i = 0; i < n; i++) { reach(i, 0); reach(i, n - 1); }
  for (let j = 1; j < n - 1; j++) { reach(0, j); reach(n - 1, j); }
  while (top > 0) {
    top--;
    const c = sView.getInt32(top << 2, LITTLE_ENDIAN), i = c % n, j = (c - i) / n;
    if (i > 0) reach(i - 1, j);
    if (i < n - 1) reach(i + 1, j);
    if (j > 0) reach(i, j - 1);
    if (j < n - 1) reach(i, j + 1);
  }
  for (let k = 0; k < size; k++) if (oView.getUint8(k) !== 1) { bark[k] = 1; wall[k] = 1; }
}
