/**
 * The nearest wall over a shipped scan (src/tree-shape.ts nearestWall, src/tree-layout.ts SCANS), at
 * the two points board task 389b1076 measured beside tree 0,1 of the real game: island_tree_02 at
 * scale 4.0528649717802185 and turn 0.28115765804214066, the points given in units from its foot at
 * full precision (opus-mcps-1128-75bb, 2026-11-29). There the field read from one site a cell gave
 * 2.8269800486415746 and 2.6320211284973705, 0.195 apart for points 0.0294 apart. Each reading here
 * is held to the reference distance to the scan's wall squares (tests/tree-fixtures.ts nearestOf),
 * and the two to differing by no more than the points' own distance apart.
 */
import { describe, expect, test } from "vitest";
import { SCANS } from "../src/tree-layout.js";
import { nearestWall, newWallHit, standTree } from "../src/tree-shape.js";
import { isWall, nearestOf } from "./tree-fixtures.js";

// game units from the tree's foot, as measured; 1e-9 units of slack is some 10^5 times a double's
// rounding at coordinates near 100 units, and far under any distance the field is read to
const A = [-1.727378985680616, 107.0061889207065] as const;
const B = [-1.7033789856806152, 107.02318892070652] as const;
const SLACK = 1e-9;

describe("the nearest wall beside island_tree_02 where board task 389b1076 saw it jump", () => {
  test("reads each point's distance to the scan's wall squares, the two no farther apart than the points", () => {
    const scan = SCANS.find(m => m.id === "island_tree_02");
    if (scan === undefined) throw new Error("no island_tree_02 among the shipped scans");
    const s = standTree(scan, 4.0528649717802185, 0.28115765804214066), a = newWallHit(), b = newWallHit();
    nearestWall(s, A[0], A[1], true, a);
    nearestWall(s, B[0], B[1], true, b);
    const signedRef = (pt: readonly [number, number], dist: number): number =>
      dist < 0 ? -nearestOf(s, pt[0], pt[1], q => !isWall(scan, q)) : nearestOf(s, pt[0], pt[1], q => isWall(scan, q));
    expect(a.dist).toBeCloseTo(signedRef(A, a.dist), 9);
    expect(b.dist).toBeCloseTo(signedRef(B, b.dist), 9);
    expect(Math.abs(a.dist - b.dist)).toBeLessThanOrEqual(Math.hypot(B[0] - A[0], B[1] - A[1]) + SLACK);
  });
});
