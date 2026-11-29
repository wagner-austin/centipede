/**
 * The trees as drawn (src/tree-field.ts): which twins of each tree round the world are built near the
 * focus and dropped far from it, at the rules' own edges (LOAD_MARGIN outside a footprint to build,
 * LOAD_MARGIN + UNLOAD_SLACK to drop); a part built a call at a time, first tree first, named and lit
 * as the plan says and drawn with its scan's bark; a tree whose scan has no bark refused by name; and
 * a world wrap moving and re-keying what is built, so nothing is built twice or lost. The trees are a
 * hand-sized box (tests/tree-fixtures.ts) stood where each case puts it.
 */
import * as THREE from "three";
import { beforeEach, describe, expect, test } from "vitest";
import { WORLD_SIZE } from "../src/terrain.js";
import { LOAD_MARGIN, TreeField, UNLOAD_SLACK } from "../src/tree-field.js";
import { TreeLayout, type PlacedTree } from "../src/tree-layout.js";
import { treeParts } from "../src/tree-mesh.js";
import { standTree, type TreeShape } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { box } from "./tree-fixtures.js";

const SCALE = 4.2, FOOTPRINT = 40;
let SHAPE: TreeShape, BARK: Map<string, THREE.MeshStandardMaterial>;
beforeEach(() => {
  // the box's own footprint at this scale is 39.6 units; given as 40, a distance that far plus a rule's
  // margin is an exact sum, so the rules' edges can be stood on exactly
  SHAPE = { ...standTree(box(), SCALE, 0), footprint: FOOTPRINT };
  BARK = new Map([["box", new THREE.MeshStandardMaterial()]]);
});

const tree = (i: number, j: number, x: number, z: number): PlacedTree => ({ i, j, x, y: 2, z, shape: SHAPE });
const fieldOf = (...trees: PlacedTree[]): { field: TreeField; scene: THREE.Scene } => {
  const scene = new THREE.Scene();
  return { field: new TreeField(scene, new TreeLayout(trees), BARK), scene };
};

/** The distance along x from a tree's foot that is exactly `gap` outside its footprint. */
function exactlyOut(gap: number): number {
  const d = FOOTPRINT + gap;
  expect(d - FOOTPRINT).toBe(gap);
  return d;
}

describe("building and dropping trees", () => {
  test("builds each twin of a tree whose footprint the focus is within LOAD_MARGIN of, where that twin stands", () => {
    // the tree stands at x 900; the focus at -900 is 200 from its twin a world width to -x, at -1100
    const { field, scene } = fieldOf(tree(0, 1, 900, 0));
    field.update(-900, 0);
    expect([...field.instances.keys()]).toStrictEqual(["0,1,-1,0"]);
    const inst = held([...field.instances.values()][0], 0, 1);
    expect([inst.a, inst.b, inst.group.position.x, inst.group.position.y, inst.group.position.z]).toStrictEqual([-1, 0, 900 - WORLD_SIZE, 2, 0]);
    expect(scene.children).toStrictEqual([inst.group]);
    expect(inst.pending.map(p => p.name)).toStrictEqual(treeParts(SHAPE, "tree:0,1").map(p => p.name));
    expect(field.stats.built).toBe(1);
    // asked again, it builds nothing twice
    field.update(-900, 0);
    expect([field.instances.size, field.stats.built]).toStrictEqual([1, 1]);
  });

  test("builds the twin a world width along z the same way, where it stands", () => {
    // the tree stands at z 900 and x 30; the focus at (30, -900) is 200 from its twin at z -1100
    const { field } = fieldOf(tree(0, 1, 30, 900));
    field.update(30, -900);
    expect([...field.instances.keys()]).toStrictEqual(["0,1,0,-1"]);
    const inst = held([...field.instances.values()][0], 0, 1);
    expect([inst.group.position.x, inst.group.position.z]).toStrictEqual([30, 900 - WORLD_SIZE]);
  });

  test("builds a tree exactly LOAD_MARGIN outside its footprint, and none farther", () => {
    const at = exactlyOut(LOAD_MARGIN);
    const near = fieldOf(tree(0, 0, 0, 0)), far = fieldOf(tree(0, 0, 0, 0));
    near.field.update(at, 0);
    far.field.update(at * (1 + Number.EPSILON), 0);
    expect([near.field.instances.size, far.field.instances.size]).toStrictEqual([1, 0]);
  });

  test("keeps a built tree to exactly LOAD_MARGIN + UNLOAD_SLACK outside its footprint, and drops it past that", () => {
    const at = exactlyOut(LOAD_MARGIN + UNLOAD_SLACK);
    const kept = fieldOf(tree(0, 0, 0, 0)), dropped = fieldOf(tree(0, 0, 0, 0));
    for (const f of [kept.field, dropped.field]) { f.update(0, 0); f.fill(0, 0); }
    const geometry = held(dropped.field.meshes()[0], 0, 1).geometry;
    let disposed = false;
    geometry.addEventListener("dispose", () => { disposed = true; });
    kept.field.update(at, 0);
    dropped.field.update(at * (1 + Number.EPSILON), 0);
    expect([kept.field.instances.size, kept.scene.children.length, kept.field.stats.unloaded]).toStrictEqual([1, 1, 0]);
    expect([dropped.field.instances.size, dropped.scene.children.length, dropped.field.stats.unloaded, disposed]).toStrictEqual([0, 0, 1, true]);
  });
});

describe("building a tree's parts", () => {
  test("builds one part a call, in its plan's order, named, lit and drawn with its scan's bark, then says none is left", () => {
    const { field } = fieldOf(tree(0, 0, 0, 0));
    field.update(0, 0);
    const want = treeParts(SHAPE, "tree:0,0"), inst = held([...field.instances.values()][0], 0, 1);
    for (const [q, plan] of want.entries()) {
      expect(field.work()).toBe(true);
      const mesh = held(inst.meshes[q], q, inst.meshes.length);
      expect([mesh.name, mesh.userData["component"], mesh.userData["kind"], mesh.castShadow, mesh.receiveShadow]).toStrictEqual([plan.name, "trunk", plan.kind, false, true]);
      expect(mesh.material).toBe(BARK.get("box"));
      expect(mesh.parent).toBe(inst.group);
      expect(field.stats.parts).toBe(q + 1);
    }
    expect(field.work()).toBe(false);
    expect(field.meshes()).toStrictEqual(inst.meshes);
  });

  test("goes on to the next tree begun once the first has all its parts", () => {
    const { field } = fieldOf(tree(0, 0, 0, 0), tree(1, 0, 30, 0));
    field.update(15, 0);
    const [first, second] = [...field.instances.values()];
    if (first === undefined || second === undefined) throw new Error("two trees were not begun");
    const parts = first.pending.length;
    for (let q = 0; q < parts; q++) field.work();
    expect([first.meshes.length, second.meshes.length]).toStrictEqual([parts, 0]);
    expect(field.work()).toBe(true);
    expect([first.meshes.length, second.meshes.length]).toStrictEqual([parts, 1]);
  });

  test("fills every tree round a point whole at once", () => {
    const { field } = fieldOf(tree(0, 0, 0, 0), tree(1, 0, 30, 0));
    field.fill(15, 0);
    expect(field.meshes()).toHaveLength(2 * treeParts(SHAPE, "t").length);
    expect([...field.instances.values()].every(i => i.pending.length === 0)).toBe(true);
  });

  test("refuses to build a part of a tree whose scan has no bark, naming the scan", () => {
    const scene = new THREE.Scene(), field = new TreeField(scene, new TreeLayout([tree(0, 0, 0, 0)]), new Map());
    field.update(0, 0);
    expect(field.instances.size).toBe(1);
    expect(() => field.work()).toThrow("TREE_BARK_MISSING: no bark for scan box");
  });
});

describe("the world wrapping", () => {
  test("moves every built tree with it and keys it as the twin it now is, so none is built again or lost", () => {
    // built at its own place near x 900, then the world wraps a width to -x: the same meshes now stand
    // at x 900 - WORLD_SIZE as twin -1, and the focus there finds them built
    const { field } = fieldOf(tree(2, 3, 900, 0));
    field.fill(900, 0);
    const meshes = field.meshes(), inst = held([...field.instances.values()][0], 0, 1);
    field.shift(-WORLD_SIZE, 0);
    expect([...field.instances.keys()]).toStrictEqual(["2,3,-1,0"]);
    expect([inst.a, inst.b, inst.group.position.x]).toStrictEqual([-1, 0, 900 - WORLD_SIZE]);
    expect(field.stats.shifts).toBe(1);
    field.update(900 - WORLD_SIZE, 0);
    expect([field.instances.size, field.stats.built, field.stats.unloaded]).toStrictEqual([1, 1, 0]);
    expect(field.meshes()).toStrictEqual(meshes);
    // and along z the same way
    field.shift(0, WORLD_SIZE);
    expect([...field.instances.keys()]).toStrictEqual(["2,3,-1,1"]);
    expect(inst.group.position.z).toBe(WORLD_SIZE);
  });
});
