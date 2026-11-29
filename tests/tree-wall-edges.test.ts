/**
 * The nearest wall and the start's stand-off (src/tree-shape.ts nearestWall, standOff) at their
 * edges: the grid's first and last rows and columns and the cells past them, a distance under a unit,
 * a point at a cell's very middle, and a bark cell exactly the cleared reach off the start's line.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { GRID_RES, METRE, buildScan, nearestWall, newWallHit, standOff, standTree, type ScanModel, type TreeShape } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { ANCHOR, box, isBark, triangles } from "./tree-fixtures.js";

// the box at scale 1, unturned: a scan metre is METRE units, and (u, v) in metres is (u, v) x METRE;
// built afresh for each case (tests/tree-fixtures.ts says why)
const k = METRE;
let BOX: ScanModel, s: TreeShape, n: number;
beforeEach(() => { BOX = box(); s = standTree(BOX, 1, 0); n = BOX.n; });
/** The middle of grid cell (i, j), in units from the foot. */
const middle = (i: number, j: number): [number, number] => [(BOX.ox + (i + 0.5) * GRID_RES) * k, (BOX.oz + (j + 0.5) * GRID_RES) * k];

describe("the nearest wall", () => {
  test("is found from every cell of the grid's first and last rows and columns, and from none past them", () => {
    const mid = Math.floor(n / 2);
    for (const [i, j] of [[0, mid], [n - 1, mid], [mid, 0], [mid, n - 1], [0, 0], [n - 1, n - 1]] as const) {
      const hit = newWallHit();
      nearestWall(s, ...middle(i, j), true, hit);
      expect(hit.dist).toBeGreaterThan(0);
      expect(hit.dist).toBeLessThan(Infinity);
    }
    for (const [i, j] of [[-1, mid], [n, mid], [mid, -1], [mid, n]] as const) {
      const hit = newWallHit();
      nearestWall(s, ...middle(i, j), true, hit);
      expect(hit.dist).toBe(Infinity);
    }
  });

  test("measures a point under a unit off a wall cell's edge at that distance", () => {
    // the wall cell holding the box's +u face on the v = 0 row, and a point half a unit past its edge
    // along +u: two cells on, so that cell's edge, level with the point, is the nearest wall
    const c = Math.floor((Math.fround(0.05) - BOX.ox) / GRID_RES), r = Math.floor((0 - BOX.oz) / GRID_RES), [cx, cz] = middle(c, r);
    const hit = newWallHit(), edge = cx + (GRID_RES / 2) * k;
    nearestWall(s, edge + 0.5, cz, true, hit);
    expect(hit.x).toBeCloseTo(edge, 9);
    expect(hit.z).toBeCloseTo(cz, 9);
    expect(hit.dist).toBeCloseTo(0.5, 9);
    expect([hit.nx, hit.nz]).toStrictEqual([1, 0]);
  });

  test("is no distance, and +x, from a point at the very middle of a bark cell", () => {
    const mid = Math.floor(n / 2), hit = newWallHit();
    nearestWall(s, ...middle(mid, mid), false, hit);
    expect([hit.dist, hit.nx, hit.nz]).toStrictEqual([0, 1, 0]);
  });
});

describe("the start's stand-off", () => {
  test("leaves a bark cell exactly the cleared reach off the line clear of it, and one a hair nearer in the band", () => {
    // a fin a fraction of a cell across, so one cell is bark, and the heading along +z: the cell's
    // middle is its u x METRE off the line, and the reach is clear plus half the cell's diagonal
    const fin = buildScan("fin", triangles(ANCHOR, [[0.0513, 0, 0.0101], [0.0513, 0, 0.0102], [0.0513, 0.001, 0.01015]]));
    const bark = [...Array(fin.n * fin.n).keys()].filter(q => isBark(fin, q));
    expect(bark).toHaveLength(1);
    const one = standTree(fin, 1, 0), q = held(bark[0], 0, bark.length);
    const off = (fin.ox + ((q % fin.n) + 0.5) * GRID_RES) * k, half = GRID_RES * Math.SQRT1_2 * k;
    const exact = [0, 1, -1, 2, -2].map(e => off - half + e * Number.EPSILON * off).find(clear => clear + half === off);
    if (exact === undefined) throw new Error("no clearance puts the reach exactly at the cell");
    expect(() => standOff(one, 0, exact)).toThrow(/^TREE_NO_BARK/);
    expect(standOff(one, 0, exact + 1e-9)).toBeGreaterThan(-Infinity);
  });
});
