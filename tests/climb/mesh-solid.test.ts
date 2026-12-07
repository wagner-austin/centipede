/**
 * mesh-solid.ts on meshes worked by hand (a box of known volume, and each way a solid can be refused)
 * and on the game's own drawn trees, whose triangle counts were read off the shipped scans by a separate
 * script before this test was written (scratchpad topo.ts, board task 389b1076): island_tree_01 is
 * 33608 triangles stood in the soil, with one 72-edge cut, and island_tree_02 26322 less its doubled
 * pair, 26320, with one 64-edge cut. The game closes each cut under the soil (tree-scan.ts's closeCut)
 * with a skirt of 2 n triangles and a floor of n - 2, so it draws 33608 + 214 and 26320 + 190.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ORIGIN_START } from "../../src/start.js";
import { TreeField } from "../../src/tree-field.js";
import { TreeLayout, placeTrees } from "../../src/tree-layout.js";
import { held } from "../../src/util.js";
import { WORLD_SEED } from "../../src/world.js";
import { drawnSolids, signedVolume, type Solid } from "./mesh-solid.js";

/** A mesh of a tree's part, in a group standing at `at`, from corners and faces counter-clockwise from outside. */
function part(group: THREE.Group, corners: readonly (readonly [number, number, number])[], faces: readonly (readonly number[])[], name = "tree:0,0:low"): THREE.Mesh {
  const index: number[] = [];
  for (const f of faces) for (let c = 1; c + 1 < f.length; c++) index.push(held(f[0], 0, f.length), held(f[c], c, f.length), held(f[c + 1], c + 1, f.length));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corners.flat(), 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g);
  mesh.name = name;
  mesh.userData["component"] = "trunk";
  group.add(mesh);
  return mesh;
}

/** The box [x0, x1] x [y0, y1] x [-1, 1], its six faces wound out; the first five leave its bottom open. */
function box(x0: number, x1: number, y0: number, y1: number): { corners: [number, number, number][]; faces: number[][] } {
  return {
    corners: [[x0, y0, -1], [x1, y0, -1], [x1, y0, 1], [x0, y0, 1], [x0, y1, -1], [x1, y1, -1], [x1, y1, 1], [x0, y1, 1]],
    faces: [[4, 7, 6, 5], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2], [0, 1, 2, 3]],
  };
}

const one = (solids: readonly Solid[]): Solid => {
  expect(solids.map(s => s.name)).toHaveLength(1);
  return held(solids[0], 0, solids.length);
};

describe("a box 2 by 4 by 2", () => {
  test("is one closed solid of its 12 triangles as drawn, enclosing 16", () => {
    const g = new THREE.Group(), b = box(-1, 1, -10, -6);
    const s = one(drawnSolids([part(g, b.corners, b.faces)], 1));
    expect([s.positions.length / 3, s.tris.length / 3]).toStrictEqual([8, 12]);
    expect(signedVolume(s)).toBeCloseTo(16, 12);
  });

  test("split into two parts of one tree, its shared corners are welded back into the same solid", () => {
    const g = new THREE.Group(), b = box(-1, 1, -10, -6);
    const s = one(drawnSolids([part(g, b.corners, b.faces.slice(0, 2)), part(g, b.corners, b.faces.slice(2))], 1));
    expect(s.positions.length / 3).toBe(8);
    expect(signedVolume(s)).toBeCloseTo(16, 12);
  });

  test("moved with its group to (100, 0, -50), it is the same solid there", () => {
    const g = new THREE.Group(), b = box(-1, 1, -10, -6);
    g.position.set(100, 0, -50);
    const s = one(drawnSolids([part(g, b.corners, b.faces)], 1));
    expect([...s.positions.slice(0, 3)]).toStrictEqual([99, -10, -51]);
    expect(signedVolume(s)).toBeCloseTo(16, 9);
  });
});

describe("a solid is refused by name", () => {
  test("open: a box drawn without its bottom walks its bottom's 4 edges one way only, and nothing closes it", () => {
    const g = new THREE.Group(), b = box(-1, 1, -10, -6);
    expect(() => drawnSolids([part(g, b.corners, b.faces.slice(0, 5))], 1))
      .toThrow(/^SOLID_OPEN: tree:0,0:trunk@\d+ walks 4 edges more one way than the other, the first between vertices \d and \d$/);
  });

  test("wound inside out", () => {
    const g = new THREE.Group(), b = box(-1, 1, -10, -6);
    expect(() => drawnSolids([part(g, b.corners, b.faces.map(f => [...f].reverse()))], 1)).toThrow(/^SOLID_INSIDE_OUT: tree:0,0:trunk@\d+ encloses -1\.600e\+1, not a positive volume$/);
  });

  test("where two boxes of one tree pass through each other", () => {
    const g = new THREE.Group(), a = box(-1, 1, -10, -6), b = box(0, 2, -10, -6);
    expect(() => drawnSolids([part(g, a.corners, a.faces), part(g, b.corners, b.faces)], 1)).toThrow(/^SOLID_SELF_CROSSING: tree:0,0:trunk@\d+'s triangles \d+ and \d+ cross near/);
  });

  test("with a triangle of no area: a closed tetrahedron with three corners on a line", () => {
    // (0,0,0), (1,0,0) and (2,0,0) are collinear, so its face on them, its first, has no area
    const g = new THREE.Group(), corners: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0]];
    expect(() => drawnSolids([part(g, corners, [[0, 1, 2], [0, 3, 1], [1, 3, 2], [2, 3, 0]])], 1)).toThrow(/^SOLID_DEGENERATE_TRIANGLE: tree:0,0:trunk@\d+'s triangle 0 has no area$/);
  });

  test("unindexed, or in no group", () => {
    const g = new THREE.Group(), loose = new THREE.Mesh(new THREE.BufferGeometry());
    loose.name = "tree:0,0:low";
    expect(() => drawnSolids([loose], 1)).toThrow(/^SOLID_MESH_UNPLACED: tree:0,0:low is in no group$/);
    g.add(loose);
    expect(() => drawnSolids([loose], 1)).toThrow(/^SOLID_MESH_UNINDEXED: tree:0,0:low$/);
  });
});

describe("two closed tetrahedra sharing an edge", () => {
  // edge (0,0,0)-(0,0,1); one tetrahedron reaches +x, +y and the other -x, -y
  const corners: [number, number, number][] = [[0, 0, 0], [0, 0, 1], [1, 0, 0.5], [0, 1, 0.5], [-1, 0, 0.5], [0, -1, 0.5]];
  const first = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]], second = [[0, 4, 1], [0, 1, 5], [0, 5, 4], [1, 4, 5]];

  test("one alone is a closed solid, a sixth of the unit box its edges from (0,0,0) span", () => {
    const s = one(drawnSolids([part(new THREE.Group(), corners, first)], 1));
    expect(s.tris.length / 3).toBe(4);
    expect(signedVolume(s)).toBeCloseTo(1 / 6, 12);
  });

  test("both are refused by name: the shared edge is walked twice each way, two sheets touching along it", () => {
    expect(() => drawnSolids([part(new THREE.Group(), corners, [...first, ...second])], 1)).toThrow(
      /^SOLID_PINCHED: tree:0,0:trunk@\d+'s edge between vertices [01] and [01] is walked 2 times each way$/,
    );
  });
});

describe("the game's drawn trees, built across all four scans", () => {
  const layout = new TreeLayout(placeTrees(WORLD_SEED, ORIGIN_START)), field = new TreeField(new THREE.Scene(), layout, new Map([
    ["island_tree_01", new THREE.MeshStandardMaterial()],
    ["quiver_tree_01", new THREE.MeshStandardMaterial()],
    ["island_tree_03", new THREE.MeshStandardMaterial()],
    ["island_tree_02", new THREE.MeshStandardMaterial()],
  ]));
  const expectedTris: Readonly<Record<string, number>> = {
    island_tree_01: 33792 + 3 * 80 - 2,
    quiver_tree_01: 36052 + 3 * 82 - 2,
    island_tree_03: 19262 + 3 * 164 - 2,
    island_tree_02: 26451 + 3 * 61 - 2,
  };
  // Verify at least one placed instance of every scan (first grove of each primary row)
  const sample = layout.trees.filter(t => t.j === 0 && t.i < 4);
  for (const t of sample) field.fill(t.x, t.z);

  test("each tree twin built is one closed solid as drawn: its bark and the skirt and floor under its cut", () => {
    const solids = drawnSolids(field.meshes(), 4), built = [...field.instances.values()];
    expect(solids).toHaveLength(built.length);
    expect(new Set(built.map(i => i.tree.shape.scan.id)).size).toBe(4);
    for (const inst of built) {
      const s = solids.find(q => q.name === `tree:${String(inst.tree.i)},${String(inst.tree.j)}:trunk@${String(inst.group.id)}`);
      if (s === undefined) throw new Error(`no solid for tree ${String(inst.tree.i)},${String(inst.tree.j)}`);
      expect(s.tris.length / 3).toBe(expectedTris[inst.tree.shape.scan.id]);
    }
  });
});
