/**
 * The nearest wall (src/tree-shape.ts nearestWall) as the exact distance to its cells' squares, over
 * trees stood at random scales and turns. The reference never reads the field: it stands each wall
 * cell's square in plan by its four corners (fromScan) and measures a point to that turned square, the
 * distance to its nearest edge or 0 inside it, over every cell of the grid. Two boxes 1 cm apart make
 * the wall's shape concave, with a channel between them where the nearest wall changes side, and pairs
 * of points straddling cell edges hold the field to changing no faster than its point moves.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { GRID_RES, buildScan, fromScan, nearestWall, newWallHit, standTree, type ScanModel, type TreeShape } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { boxMesh, isBark, isWall, mergeMeshes, nearestOf } from "./tree-fixtures.js";

// two boxes 20 cm tall, 4.5 cm and 3.5 cm across in u, with a 1 cm channel between them along v
let TWO: ScanModel;
beforeAll(() => {
  TWO = buildScan("two", mergeMeshes(boxMesh(-0.05, -0.005, -0.01, 0.2, -0.03, 0.03), boxMesh(0.005, 0.04, -0.01, 0.2, -0.045, 0.01)));
});

/** A point within 8 cm of scan of the foot, in units, stood with the tree. */
function nearFoot(s: TreeShape, rng: () => number): [number, number] {
  const out = { x: 0, y: 0, z: 0 };
  fromScan(s, (rng() - 0.5) * 0.16, 0, (rng() - 0.5) * 0.16, out);
  return [out.x, out.z];
}

describe("the nearest wall, against every cell's square", () => {
  test("is the distance to the nearest wall square outside, less that to the nearest free square inside, at random scales and turns", () => {
    const rng = seededRandom(41);
    let inside = 0, outside = 0;
    for (let c = 0; c < 12; c++) {
      const s = standTree(TWO, 1 + rng() * 3, rng() * 2 * Math.PI);
      for (let p = 0; p < 25; p++) {
        const [x, z] = nearFoot(s, rng), hit = newWallHit();
        nearestWall(s, x, z, true, hit);
        const wall = nearestOf(s, x, z, q => isWall(TWO, q));
        // a point in a wall square reads it at 0: it is inside, and its depth is to the nearest free square
        const want = wall > 0 ? wall : -nearestOf(s, x, z, q => !isWall(TWO, q));
        expect(hit.dist).toBeCloseTo(want, 9);
        // the wall point is that far off, and the normal is the unit step from it toward the point (away
        // from it inside)
        expect(Math.hypot(x - hit.x, z - hit.z)).toBeCloseTo(Math.abs(want), 9);
        const sign = want > 0 ? 1 : -1;
        expect(hit.nx * Math.abs(want)).toBeCloseTo(sign * (x - hit.x), 9);
        expect(hit.nz * Math.abs(want)).toBeCloseTo(sign * (z - hit.z), 9);
        if (want > 0) outside++; else inside++;
      }
    }
    expect([inside, outside].every(count => count > 50)).toBe(true);
  });

  test("of the footprint (not steep) is the distance to the nearest bark square, 0 on it", () => {
    const rng = seededRandom(42);
    let on = 0;
    for (let c = 0; c < 12; c++) {
      const s = standTree(TWO, 1 + rng() * 3, rng() * 2 * Math.PI);
      for (let p = 0; p < 25; p++) {
        const [x, z] = nearFoot(s, rng), hit = newWallHit();
        nearestWall(s, x, z, false, hit);
        const want = nearestOf(s, x, z, q => isBark(TWO, q));
        expect(hit.dist).toBeCloseTo(want, 9);
        if (want === 0) { on++; expect([hit.dist, hit.nx, hit.nz]).toStrictEqual([0, 1, 0]); }
      }
    }
    expect(on).toBeGreaterThan(50);
  });

  test("changes no faster than its point moves, for pairs straddling cell edges, steep and not, at random scales and turns", () => {
    // each pair is up to a tenth of a cell apart about a point on a cell edge in scan, stood with the
    // tree: a field read from one site a cell, as before, jumped there by up to half a cell
    const rng = seededRandom(43), a = newWallHit(), b = newWallHit(), p = { x: 0, y: 0, z: 0 }, q = { x: 0, y: 0, z: 0 };
    let crossed = 0;
    for (let c = 0; c < 40; c++) {
      const s = standTree(TWO, 1 + rng() * 3, rng() * 2 * Math.PI), m = TWO, steep = rng() < 0.5;
      for (let t = 0; t < 100; t++) {
        // an edge between two of the grid's cells, never its own bounds, past which the field reads nothing
        const edge = m.ox + (1 + Math.floor(rng() * (m.n - 1))) * GRID_RES, along = (rng() - 0.5) * 0.16, onU = rng() < 0.5;
        const [u, v] = onU ? [edge, along] : [along, edge], angle = rng() * 2 * Math.PI, half = rng() * 0.05 * GRID_RES;
        fromScan(s, u - Math.cos(angle) * half, 0, v - Math.sin(angle) * half, p);
        fromScan(s, u + Math.cos(angle) * half, 0, v + Math.sin(angle) * half, q);
        a.dist = Infinity; b.dist = Infinity;
        nearestWall(s, p.x, p.z, steep, a);
        nearestWall(s, q.x, q.z, steep, b);
        expect(Math.abs(a.dist - b.dist)).toBeLessThanOrEqual(Math.hypot(q.x - p.x, q.z - p.z) + 1e-9);
        crossed++;
      }
    }
    expect(crossed).toBe(4000);
  });
});
