/**
 * A tree's drawn parts (src/tree-mesh.ts), cut by the rules docs/plans/trees.md gives under "Mesh and
 * draw budgets": a triangle goes to the part its centroid falls in, stood at the tree's scale and turn.
 * Below TRUNK_LOW_TOP (96 units) a part is one of 8 sectors round the foot; above it, one of 4 sectors
 * in a band of 500 units and a ring of 800 outward. Every expected part is worked by hand from those
 * rules for triangles placed on them: at scale 0.96 a scan metre is exactly 128 units, so each
 * triangle is three points in a row in scan metres whose middle, its centroid, stands exactly where
 * the case says, and the rules' edges fall on exact float32 values.
 */
import { describe, expect, test } from "vitest";
import { ORIGIN_START } from "../src/start.js";
import { placeTrees } from "../src/tree-layout.js";
import { PartKind, treeParts } from "../src/tree-mesh.js";
import { buildScan, fromScan, standTree, type TreeShape } from "../src/tree-shape.js";
import type { TrunkMesh } from "../src/tree-scan.js";
import { held } from "../src/util.js";
import { WORLD_SEED } from "../src/world.js";
import { ANCHOR, triangles } from "./tree-fixtures.js";

// 0.96 of a scan's own size is 128 units a metre; a corner a hundredth of a metre either side keeps
// each triangle above CONTACT_CAP (7.5 cm) out of the contact grid but for the anchor
const SCALE = 0.96, UNITS = 128, SPREAD = 1 / 128;

/** A triangle in scan metres whose centroid stands at (x, y, z) units at turn 0: three points along x. */
const at3 = (x: number, y: number, z: number): [number, number, number][] =>
  [[x / UNITS - SPREAD, y / UNITS, z / UNITS], [x / UNITS, y / UNITS, z / UNITS], [x / UNITS + SPREAD, y / UNITS, z / UNITS]];

/** The tree of the anchor (its first triangle) and these triangles, at scale 0.96 and the turn given. */
const treeOf = (turn: number, ...tris: [number, number, number][][]): TreeShape => standTree(buildScan("cut", triangles(ANCHOR, ...tris)), SCALE, turn);

/** The part each triangle went to, by name, read back from the parts' built geometry: its centroid's place. */
function partsOf(shape: TreeShape): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of treeParts(shape, "t")) {
    const g = part.build(), pos = g.getAttribute("position"), idx = g.getIndex();
    if (idx === null) throw new Error("no index");
    out.set(part.name, idx.count / 3);
    expect(part.component).toBe("trunk");
    expect(part.kind).toBe(part.name.startsWith("t:trunk-low:") ? PartKind.TrunkLow : PartKind.TrunkHigh);
    expect(pos.count).toBe(idx.count);
  }
  return out;
}

describe("a tree's parts", () => {
  test("take each triangle by its centroid: low by sector round the foot, high by band, sector and ring", () => {
    // the anchor's centroid is (-0.2967, 0, -0.2967) m, at 45 degrees past -x toward -z: low sector 1
    const shape = treeOf(0,
      // low, just past -x toward -z: sector 0; and at 95.875 units, just under TRUNK_LOW_TOP, the same
      at3(-100, 50, -1), at3(-100, 95.875, -1),
      // straight along -z: the start of sector 2 exactly ((-pi / 2 + pi) / 2pi of the way round is 1/4)
      at3(0, 50, -100),
      // just past +x toward +z: sector 4
      at3(100, 50, 1),
      // straight along -x from the +z side: all the way round, kept in the last sector, 7
      at3(-100, 50, 0),
      // at TRUNK_LOW_TOP exactly: high, band 0, half way round (sector 2 of 4), ring 0
      at3(100, 96, 1),
      // one band of 500 up, and an eighth under it
      at3(100, 596, 1), at3(100, 595.875, 1),
      // out along +x: ring 1 at 800 units exactly (sector 2 of 4, half way round), ring 0 at 799
      at3(800, 200, 0), at3(799, 200, 0),
      // high and straight along -x from the +z side: kept in the last of 4, 3
      at3(-100, 200, 0));
    expect([...partsOf(shape)]).toStrictEqual([
      ["t:trunk-low:1", 1], ["t:trunk-low:0", 2], ["t:trunk-low:2", 1], ["t:trunk-low:4", 1], ["t:trunk-low:7", 1],
      ["t:trunk-high:0:2:0", 3], ["t:trunk-high:1:2:0", 1], ["t:trunk-high:0:2:1", 1], ["t:trunk-high:0:3:0", 1],
    ]);
  });

  test("are cut where the tree stands turned, not where the scan's own axes put it", () => {
    // turned half round, a point 100 units along the scan's +u stands 100 along -x, a hair to +z
    // (sin pi is 1.2e-16): low sector 7, where unturned it is sector 4
    const shape = treeOf(Math.PI, at3(100, 50, 0));
    expect([...partsOf(shape).keys()]).toStrictEqual(["t:trunk-low:5", "t:trunk-low:7"]);
  });

  test("put the low parts first whatever order the scan's triangles come in", () => {
    const shape = treeOf(0, at3(100, 200, 1), at3(100, 50, 1), at3(100, 700, 1));
    expect(treeParts(shape, "t").map(p => p.name)).toStrictEqual(["t:trunk-low:1", "t:trunk-low:4", "t:trunk-high:0:2:0", "t:trunk-high:1:2:0"]);
  });
});

describe("a part's geometry", () => {
  // after the anchor's vertices 0 to 2, two triangles (3, 4, 5) and (4, 6, 5) sharing the edge from 4
  // to 5, high up so they make one part of their own, each vertex with its own normal and texture coordinate
  const shared = (): TrunkMesh => {
    const anchor = triangles(ANCHOR);
    return {
      positions: Float32Array.from([...anchor.positions, 1, 2, 0, 1.25, 2, 0, 1, 2.25, 0.25, 1.25, 2.25, 0.25]),
      normals: Float32Array.from([...anchor.normals, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0.6, 0, 0.8]),
      uvs: Float32Array.from([...anchor.uvs, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]),
      indices: Uint32Array.from([0, 1, 2, 3, 4, 5, 4, 6, 5]),
    };
  };

  test("holds its triangles' own vertices once each, stood at the tree's scale and turn, its normals turned with it", () => {
    const turn = 0.7, shape = standTree(buildScan("shared", shared()), SCALE, turn);
    const part = held(treeParts(shape, "t")[1], 1, 2), g = part.build(), idx = g.getIndex();
    if (idx === null) throw new Error("no index");
    // the shared edge's two vertices are listed once: four vertices, re-indexed in the order first met
    // (3, 4, 5, then 6)
    expect([...idx.array]).toStrictEqual([0, 1, 2, 1, 3, 2]);
    const pos = g.getAttribute("position"), nrm = g.getAttribute("normal"), uv = g.getAttribute("uv");
    const scan = [[1, 2, 0], [1.25, 2, 0], [1, 2.25, 0.25], [1.25, 2.25, 0.25]] as const;
    const wantPos = scan.map(([u, y, v]) => { const p = fromScan(shape, u, y, v, { x: 0, y: 0, z: 0 }); return [p.x, p.y, p.z]; });
    expect(Array.from({ length: 4 }, (_, q) => [pos.getX(q), pos.getY(q), pos.getZ(q)])).toStrictEqual(wantPos.map(p => p.map(Math.fround)));
    // the scan's +u turns to (cos, sin) and its +v to (-sin, cos) as its points do (fromScan): a normal
    // along u, along v, straight up, and at (0.6, 0, 0.8)
    const c = Math.cos(turn), s = Math.sin(turn);
    const wantNrm = [[c, 0, s], [-s, 0, c], [0, 1, 0], [0.6 * c - 0.8 * s, 0, 0.6 * s + 0.8 * c]];
    for (let q = 0; q < 4; q++) {
      const want = held(wantNrm[q], q, 4);
      expect(nrm.getX(q)).toBeCloseTo(held(want[0], 0, 3), 6);
      expect(nrm.getY(q)).toBeCloseTo(held(want[1], 1, 3), 6);
      expect(nrm.getZ(q)).toBeCloseTo(held(want[2], 2, 3), 6);
    }
    expect(Array.from({ length: 4 }, (_, q) => [uv.getX(q), uv.getY(q)])).toStrictEqual([[0.1, 0.2], [0.3, 0.4], [0.5, 0.6], [0.7, 0.8]].map(p => p.map(Math.fround)));
    // and it is bounded, for the camera's culling
    expect(g.boundingSphere).not.toBeNull();
  });
});

describe("the world's trees", () => {
  test("are cut into at most 30 parts each, every triangle in exactly one", () => {
    for (const t of placeTrees(WORLD_SEED, ORIGIN_START)) {
      const parts = treeParts(t.shape, "w");
      expect(parts.length).toBeLessThanOrEqual(30);
      const drawn = parts.reduce((n, p) => { const i = p.build().getIndex(); return n + (i === null ? 0 : i.count); }, 0);
      expect(drawn).toBe(t.shape.scan.mesh.indices.length);
    }
  });
});
