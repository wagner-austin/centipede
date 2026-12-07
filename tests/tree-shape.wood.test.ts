/**
 * A scan's wood cells (src/tree-shape.ts buildScan): the cells a low triangle meets in plan, and what
 * those ring round. buildScan reads only the cells its edges pass through (grid.ts's raiseEdges) and
 * leaves enclose to take in the cells they ring round, every cell whose centre the triangle covers
 * among them. That premise is held here to bounds worked from the geometry alone, over generated
 * triangles, slivers, zero-area ones and ones with an edge through grid corners exactly.
 *
 * In the grid's own measure a point (x, z) is in cell (floor((x - ox) / GRID_RES), floor((z - oz) /
 * GRID_RES)), so cell (i, j) is the square from (i, j) to (i + 1, j + 1) with its two far sides left
 * out. A triangle meets that square only when an edge passes through it or the triangle covers its
 * centre (a square no edge reaches lies wholly inside the triangle or wholly out of it). So every
 * cell the triangle meets so must be wood, and every wood cell's closed square must meet the triangle:
 * the closed square, since an edge ending exactly on a cell line, as the corner nearest the grid's
 * origin always does, may be walked into the cell beyond it. Over the shipped scans, whose wood also
 * takes in the hollows their trunks ring round, the first bound is held for every triangle under
 * CONTACT_CAP.
 */
import { describe, expect, test } from "vitest";
import { SCANS } from "../src/tree-layout.js";
import { CONTACT_CAP, GRID_RES, buildScan } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { triangles } from "./tree-fixtures.js";

/** A point in grid cells: (x - ox) / GRID_RES and (z - oz) / GRID_RES. */
interface Cellwise { readonly u: number; readonly w: number }

/** Whether (u, w) lies in cell (i, j): from its near sides up to, but not on, its far ones. */
const inCell = (p: Cellwise, i: number, j: number): boolean => p.u >= i && p.u < i + 1 && p.w >= j && p.w < j + 1;

/**
 * The piece of the segment from a to b inside cell (i, j)'s closed square (Liang and Barsky's clip),
 * as the segment's parameters at its two ends, or none when the segment misses that square.
 */
function clip(a: Cellwise, b: Cellwise, i: number, j: number): readonly [number, number] | undefined {
  const du = b.u - a.u, dw = b.w - a.w;
  let lo = 0, hi = 1;
  for (const [p, q] of [[-du, a.u - i], [du, i + 1 - a.u], [-dw, a.w - j], [dw, j + 1 - a.w]] as const) {
    if (p === 0) { if (q < 0) return undefined; continue; }
    const t = q / p;
    if (p < 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    if (lo > hi) return undefined;
  }
  return [lo, hi];
}

/**
 * Whether the segment from a to b passes through cell (i, j) itself: its piece in the closed square is
 * in the cell unless it lies only on a far side, which the piece's middle tells.
 */
function passes(a: Cellwise, b: Cellwise, i: number, j: number): boolean {
  const piece = clip(a, b, i, j);
  if (piece === undefined) return false;
  const t = (piece[0] + piece[1]) / 2;
  return inCell({ u: a.u + t * (b.u - a.u), w: a.w + t * (b.w - a.w) }, i, j);
}

/**
 * Whether point p lies in the triangle abc, its edges included. A triangle with no area in plan covers
 * nothing of its own: every point on the line through it would read every side's sign as zero, so its
 * corners and edges, bounded, are left to passes.
 */
function covers(a: Cellwise, b: Cellwise, c: Cellwise, p: Cellwise): boolean {
  const side = (s: Cellwise, e: Cellwise, q: Cellwise): number => (e.u - s.u) * (q.w - s.w) - (e.w - s.w) * (q.u - s.u);
  if (side(a, b, c) === 0) return false;
  const s = [side(a, b, p), side(b, c, p), side(c, a, p)];
  return s.every(v => v >= 0) || s.every(v => v <= 0);
}

/** What a triangle's scan made of its wood cells, against the bounds: the cells counted where it covers the centre and where an edge passes. */
interface Tally { inside: number; edge: number }

/** Hold one triangle's wood cells between the two bounds, adding to the tally. */
function holdWood(corners: readonly (readonly [number, number, number])[], tally: Tally): void {
  // the corners as the mesh holds them, float32
  const tri = corners.map(([x, y, z]): [number, number, number] => [Math.fround(x), Math.fround(y), Math.fround(z)]);
  const m = buildScan("one", triangles(tri));
  const [a, b, c] = tri.map(([x, , z]) => ({ u: (x - m.ox) / GRID_RES, w: (z - m.oz) / GRID_RES }));
  if (a === undefined || b === undefined || c === undefined) throw new Error("a triangle has three corners");
  const sides = [[a, b], [b, c], [c, a]] as const;
  for (let k = 0; k < m.n * m.n; k++) {
    const i = k % m.n, j = Math.floor(k / m.n), wood = held(m.woodCells[k], k, m.woodCells.length) === 1;
    const centre = covers(a, b, c, { u: i + 0.5, w: j + 0.5 }), through = sides.some(([p, q]) => passes(p, q, i, j));
    if (centre || through) expect(wood).toBe(true);
    if (wood) expect(centre || sides.some(([p, q]) => clip(p, q, i, j) !== undefined)).toBe(true);
    if (centre && !through) tally.inside++;
    if (through) tally.edge++;
  }
}

describe("a scan's wood cells", () => {
  test("take in every cell a low triangle meets in plan, and none whose square it misses, over triangles, slivers and zero-area ones", () => {
    const rng = seededRandom(29), span = 20 * GRID_RES;
    const corner = (): [number, number, number] => [rng() * span - span / 2, rng() * 0.06 - 0.01, rng() * span - span / 2];
    const tally = { inside: 0, edge: 0 };
    for (let c = 0; c < 150; c++) {
      const a = corner(), b = corner(), t = rng(), kind = c % 3;
      // an ordinary triangle; a sliver, its third corner a hundredth of a millimetre off the line from a
      // to b; and one with no area, its third corner a's own
      const third: [number, number, number] = kind === 0 ? corner() : kind === 1 ? [a[0] + t * (b[0] - a[0]) + 1e-5, a[1], a[2] + t * (b[2] - a[2])] : [a[0], a[1], a[2]];
      holdWood([a, b, third], tally);
    }
    // cells taken in by enclose alone, ringed by edge cells, not only the edges' own
    expect(tally.inside).toBeGreaterThan(400);
    expect(tally.edge).toBeGreaterThan(2000);
  });

  test("take in every cell beside an edge that crosses the grid's corners exactly, from corner to corner", () => {
    // an edge along x = z: the grid's origin is the same along x and z (the lowest of the corners' x and
    // z less the margin), so the edge's walk reads the same numbers along both and crosses every cell line
    // at a grid corner, stepping from cell (i, i) to (i + 1, i + 1)
    const rng = seededRandom(31), span = 20 * GRID_RES;
    const tally = { inside: 0, edge: 0 };
    for (let c = 0; c < 60; c++) {
      const p = rng() * span - span / 2, q = rng() * span - span / 2, y = rng() * 0.06 - 0.01;
      holdWood([[p, y, p], [q, y, q], [rng() * span - span / 2, y, rng() * span - span / 2]], tally);
    }
    expect(tally.inside).toBeGreaterThan(400);
  });

  test("take in only the cells a triangle with no area passes through, none along the line beyond it: one point thrice, and corners in a row along x = z", () => {
    // along x = z every cell centre (i + 0.5, i + 0.5) lies exactly on the line through the corners, in
    // the grid's own numbers (ox equals oz), so wood spread along that line past the corners, or an
    // oracle that read the whole line as covered, is met cell by cell
    const tally = { inside: 0, edge: 0 }, y = 0.01;
    // one point, its three corners the same
    holdWood([[1.5 * GRID_RES, y, 1.5 * GRID_RES], [1.5 * GRID_RES, y, 1.5 * GRID_RES], [1.5 * GRID_RES, y, 1.5 * GRID_RES]], tally);
    // two corners the same and the third along the diagonal from them; and three distinct in a row
    holdWood([[-2 * GRID_RES, y, -2 * GRID_RES], [3 * GRID_RES, y, 3 * GRID_RES], [-2 * GRID_RES, y, -2 * GRID_RES]], tally);
    holdWood([[-2 * GRID_RES, y, -2 * GRID_RES], [0.5 * GRID_RES, y, 0.5 * GRID_RES], [3 * GRID_RES, y, 3 * GRID_RES]], tally);
    expect(tally.inside).toBe(0);
    // a single cell for the point, and the diagonal's cells and the two beside each corner it crosses for each run
    expect(tally.edge).toBeGreaterThan(2 * 5);
  });

  test("take in every cell each low triangle of a shipped scan meets in plan", () => {
    expect(SCANS.map(m => m.id)).toStrictEqual(["island_tree_01", "quiver_tree_01", "island_tree_03", "island_tree_02"]);
    for (const m of SCANS) {
      let low = 0, met = 0;
      for (let t = 0; t < m.corners.length / 9; t++) {
        const f = (c: number, a: number): number => held(m.corners[t * 9 + c * 3 + a], t * 9 + c * 3 + a, m.corners.length);
        if (Math.min(f(0, 1), f(1, 1), f(2, 1)) >= CONTACT_CAP) continue;
        low++;
        const [a, b, c] = [0, 1, 2].map(q => ({ u: (f(q, 0) - m.ox) / GRID_RES, w: (f(q, 2) - m.oz) / GRID_RES }));
        if (a === undefined || b === undefined || c === undefined) throw new Error("a triangle has three corners");
        const sides = [[a, b], [b, c], [c, a]] as const;
        for (let i = Math.floor(Math.min(a.u, b.u, c.u)); i <= Math.floor(Math.max(a.u, b.u, c.u)); i++) {
          for (let j = Math.floor(Math.min(a.w, b.w, c.w)); j <= Math.floor(Math.max(a.w, b.w, c.w)); j++) {
            if (!covers(a, b, c, { u: i + 0.5, w: j + 0.5 }) && !sides.some(([p, q]) => passes(p, q, i, j))) continue;
            met++;
            expect(held(m.woodCells[j * m.n + i], j * m.n + i, m.woodCells.length)).toBe(1);
          }
        }
      }
      // the scan's low bark is hundreds of triangles over thousands of cells
      expect(low).toBeGreaterThan(500);
      expect(met).toBeGreaterThan(1000);
    }
  });
});
