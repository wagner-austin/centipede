/**
 * The face a bark search lands on (board task 389b1076): BarkHit's triangle, the tree it is on,
 * and the triangle's own outward normal, which a cast within CAST_TOLERANCE of the bark reads in place
 * of the way out, float noise at such a gap. Worked from the box fixture's construction: tests/
 * tree-fixtures.ts winds each quad face as triangles 2k and 2k + 1, its +x face (corners 1, 5, 6, 2)
 * the sixth, so triangles 10 and 11, facing +x.
 */
import { describe, expect, test } from "vitest";
import { barkNearest, newBarkHit } from "../src/bark-nearest.js";
import { TreeLayout } from "../src/tree-layout.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { boxMesh } from "./tree-fixtures.js";

// scale 0.0075 makes a unit one scan metre (0.0075 x 400 / 3 is exactly 1)
const UNIT = 0.0075;
const BOX = buildScan("face-box", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05));

describe("barkNearest's face", () => {
  test("off the box's +x face, its triangle is one of that face's two and its normal +x", () => {
    for (const z of [-0.04, -0.01, 0.02, 0.045]) for (const gap of [0.01, 1e-6, 1e-13, 0]) {
      const hit = barkNearest(standTree(BOX, UNIT, 0), 0.05 + gap, 0.1, z, 1, null, newBarkHit());
      expect([10, 11]).toContain(hit.tri);
      // the face's corners share x exactly, so its normal is exactly +x (+ 0 reads a -0 as 0)
      expect([hit.fx + 0, hit.fy + 0, hit.fz + 0]).toStrictEqual([1, 0, 0]);
    }
  });

  test("on the box turned a sixth of a turn, the face's normal turned with it", () => {
    // standTree turns scan (u, v) to (cos u - sin v, sin u + cos v): the +u face faces (cos, 0, sin)
    const turn = Math.PI / 3, c = Math.cos(turn), s = Math.sin(turn);
    const hit = barkNearest(standTree(BOX, UNIT, turn), 0.06 * c, 0.1, 0.06 * s, 1, null, newBarkHit());
    expect([10, 11]).toContain(hit.tri);
    expect(Math.abs(hit.fx - c) + Math.abs(hit.fy) + Math.abs(hit.fz - s)).toBeLessThan(1e-12);
  });

  test("written over by a search that finds nothing, names no triangle", () => {
    const shape = standTree(BOX, UNIT, 0), hit = barkNearest(shape, 0.06, 0.1, 0, 1, null, newBarkHit());
    expect(hit.tri).toBeGreaterThanOrEqual(0);
    barkNearest(shape, 5, 5, 5, 1, null, hit);
    expect(hit.gap).toBe(Infinity);
    expect(hit.tri).toBe(-1);
  });
});

describe("woodNearest's face and tree", () => {
  // two boxes a metre apart along x, the second turned a quarter turn, so its +u face faces +z
  const trees = [
    { i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(BOX, UNIT, 0) },
    { i: 1, j: 0, x: 1, y: 0, z: 0, shape: standTree(BOX, UNIT, Math.PI / 2) },
  ];
  const layout = new TreeLayout(trees);

  test("names the tree in its list and that tree's face, turned as it stands", () => {
    // one hit asked of each tree in turn and back, as the bark search's warm start asks them
    const hit = newBarkHit();
    layout.woodNearest(0.06, 0.1, 0, 1, null, hit);
    expect(hit.tree).toBe(trees[0]);
    expect([hit.fx + 0, hit.fy + 0, hit.fz + 0]).toStrictEqual([1, 0, 0]);
    expect([10, 11]).toContain(hit.tri);
    const second = layout.woodNearest(1, 0.1, 0.06, 1, null, hit);
    expect(second.tree).toBe(trees[1]);
    expect(layout.woodNearest(0.06, 0.1, 0, 1, null, hit).tree).toBe(trees[0]);
    layout.woodNearest(1, 0.1, 0.06, 1, null, hit);
    expect([10, 11]).toContain(second.tri);
    expect(Math.abs(second.fx) + Math.abs(second.fy) + Math.abs(second.fz - 1)).toBeLessThan(1e-12);
  });

  test("written over by a search that finds nothing, names no tree and no triangle", () => {
    const hit = layout.woodNearest(0.06, 0.1, 0, 1, null, newBarkHit());
    layout.woodNearest(0.5, 3, 0.5, 0.01, null, hit);
    expect([hit.gap, hit.tree, hit.tri]).toStrictEqual([Infinity, null, -1]);
  });

  test("barkNearest, of one shape alone, names no tree, written over a hit that named one", () => {
    const hit = layout.woodNearest(0.06, 0.1, 0, 1, null, newBarkHit());
    expect(barkNearest(standTree(BOX, UNIT, 0), 0.06, 0.1, 0, 1, null, hit).tree).toBeNull();
  });
});
