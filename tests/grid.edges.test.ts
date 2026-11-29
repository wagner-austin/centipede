/**
 * Raising a grid along the triangles' edges (src/grid.ts raiseEdges) against a reference written
 * another way: each edge clipped to each cell's square by Liang-Barsky, the cell raised to the higher
 * end of what is left, so upright bark, which covers no cell centre in plan, still marks every cell
 * it stands in.
 */
import { describe, expect, test } from "vitest";
import { NONE, raiseEdges } from "../src/grid.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** The part of segment (x0, z0)-(x1, z1) inside [sx, sx + res] x [sz, sz + res], as its parameter range, or null; length in plan alongside. */
function clip(x0: number, z0: number, x1: number, z1: number, sx: number, sz: number, res: number): { t0: number; t1: number; length: number } | null {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dz = z1 - z0;
  for (const [p, q] of [[-dx, x0 - sx], [dx, sx + res - x0], [-dz, z0 - sz], [dz, sz + res - z0]] as const) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return { t0, t1, length: (t1 - t0) * Math.hypot(dx, dz) };
}

describe("raiseEdges", () => {
  test("raises every cell an edge crosses to the edge's highest point inside it, and only those, over generated triangles", () => {
    const next = seededRandom(41);
    let raised = 0;
    for (let c = 0; c < 60; c++) {
      const ox = (next() - 0.5) * 6, oz = (next() - 0.5) * 6, n = 6 + Math.floor(next() * 10), res = 0.05 + next() * 0.15;
      const mid = (o: number): number => o + n * res * (next() * 1.6 - 0.3);
      const tris = Float32Array.from({ length: 9 * (1 + Math.floor(next() * 3)) }, (_, k) => (k % 3 === 1 ? next() : k % 3 === 0 ? mid(ox) : mid(oz)));
      const got = new Float32Array(n * n).fill(NONE);
      raiseEdges(tris, ox, oz, n, res, got);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        let want = NONE, grazed = false;
        for (let t = 0; t < tris.length; t += 9) for (const [a, b] of [[0, 3], [3, 6], [6, 0]] as const) {
          const v = (q: number): number => held(tris[t + q], t + q, tris.length);
          const part = clip(v(a), v(a + 2), v(b), v(b + 2), ox + i * res, oz + j * res, res);
          if (part === null) continue;
          // an edge that only touches the square's side or corner is the walk's to take or leave
          if (part.length < 1e-9) { grazed = true; continue; }
          const y = (s: number): number => v(a + 1) + (v(b + 1) - v(a + 1)) * s;
          want = Math.max(want, y(part.t0), y(part.t1));
        }
        const k = j * n + i;
        if (want === NONE) { if (!grazed) expect(held(got[k], k, got.length)).toBe(NONE); continue; }
        raised++;
        expect(held(got[k], k, got.length)).toBeCloseTo(want, 5);
      }
    }
    expect(raised).toBeGreaterThan(500);
  });

  test("keeps a cell's own height where it is higher, and raises it where the edge is", () => {
    // one edge along z = 0.5 from x 0.1 to 1.9, rising from 0 to 1.8; 2 x 1 cells of 1
    const tris = Float32Array.of(0.1, 0, 0.5, 1.9, 1.8, 0.5, 1.9, 1.8, 0.5);
    const got = Float32Array.of(5, 0.2);
    raiseEdges(tris, 0, 0, 2, 1, got);
    // the first cell holds 5, above the edge's 0.9 at x 1; the second rises to the edge's end at 1.8
    expect(held(got[0], 0, got.length)).toBe(5);
    expect(held(got[1], 1, got.length)).toBeCloseTo(1.8, 6);
  });

  test("marks the cells an upright face stands in, which no cell centre lies under", () => {
    // a wall from (0.1, 0.25) to (2.9, 0.25), 0 to 2 high, on a 3 x 2 grid of 1: the row it runs along, not the row beside
    const wall = Float32Array.of(0.1, 0, 0.25, 2.9, 0, 0.25, 2.9, 2, 0.25, 0.1, 0, 0.25, 2.9, 2, 0.25, 0.1, 2, 0.25);
    const got = new Float32Array(6).fill(NONE);
    raiseEdges(wall, 0, 0, 3, 1, got);
    expect([...got]).toStrictEqual([2, 2, 2, NONE, NONE, NONE]);
    // an edge seen end-on from above, a single point in plan, raises its one cell to its higher end
    const post = Float32Array.of(0.5, 0, 0.5, 0.5, 3, 0.5, 0.5, 3, 0.5);
    const one = new Float32Array(1).fill(NONE);
    raiseEdges(post, 0, 0, 1, 1, one);
    expect(held(one[0], 0, one.length)).toBe(3);
  });

  test("raises all four cells round a corner the edge passes through exactly, the two beside it to its height there", () => {
    // from (0.5, 0.5) at height 0 to (3.5, 3.5) at 3, over a 2 x 2 grid of 1 at (1, 1), worked by hand:
    // it enters the grid through its corner (1, 1) a sixth of the way along, passes through the grid's
    // middle corner (2, 2) halfway, at height 1.5, and leaves by its corner (3, 3) at 2.5. It runs
    // through the cells at (1, 1) and (2, 2), and touches the two beside the middle corner there. The
    // triangle's other two edges, along x = 0.5 and z = 3.5, lie off the grid.
    const tri = Float32Array.of(0.5, 0, 0.5, 3.5, 3, 3.5, 0.5, 0, 3.5);
    const got = new Float32Array(4).fill(NONE);
    raiseEdges(tri, 1, 1, 2, 1, got);
    expect([...got]).toStrictEqual([1.5, 1.5, 1.5, 2.5]);
  });

  test("leaves the grid untouched by edges wholly off it on any side", () => {
    const got = new Float32Array(4).fill(NONE);
    for (const [x, z] of [[-1, 0.5], [3, 0.5], [0.5, -1], [0.5, 3]] as const) {
      raiseEdges(Float32Array.of(x, 1, z, x + 0.5, 1, z + 0.5, x, 1, z + 0.5), 0, 0, 2, 1, got);
    }
    expect([...got]).toStrictEqual([NONE, NONE, NONE, NONE]);
  });
});
