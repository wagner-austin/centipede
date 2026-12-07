/**
 * The trees as drawn: each tree near the centipede built into the scene part by part (tree-mesh.ts),
 * a piece per frame as chunks are, and dropped again once far. Contact never waits on this: every
 * query answers from the layout's shapes (tree-layout.ts), which these meshes are made from.
 *
 * A tree near the world's wrap edge is drawn at its twin nearest the centipede, keyed by its cell and
 * by which twin it is; when the world wraps, every built tree moves with it and is re-keyed, so the
 * same meshes stay, none is built twice and none goes missing.
 */
import * as THREE from "three";
import { treeParts, type PartPlan } from "./tree-mesh.js";
import type { PlacedTree, TreeLayout } from "./tree-layout.js";
import { buildTreeLeafMesh, leafBladeGeometry, writeLeafMatrix, type LeafField, type TreeLeaf } from "./tree-leaves.js";
import { WORLD_SIZE } from "./terrain.js";

/**
 * A tree is built once the centipede's focus comes within this of its footprint, and dropped beyond
 * LOAD_MARGIN + UNLOAD_SLACK, which is also as far as the camera draws (game.ts): the bark's haze
 * (bark-shader.ts) has all but hidden a tree this far off, so it comes out of the haze when built.
 */
export const LOAD_MARGIN = 280;
export const UNLOAD_SLACK = 120;

/** A tree built (or being built) at one of its twins round the world. */
export interface TreeInstance {
  readonly tree: PlacedTree;
  /** Which twin: how many world widths from the tree's own place along x and z. */
  a: number;
  b: number;
  readonly group: THREE.Group;
  /** Parts still to build, in order. */
  readonly pending: PartPlan[];
  readonly meshes: THREE.Mesh[];
  /** Dynamic canopy leaf InstancedMesh for trees (null for boulders or tests without leaves). */
  readonly leavesMesh: THREE.InstancedMesh | null;
  readonly leaves: readonly TreeLeaf[];
}

/** How many trees were built and dropped, parts built, and times the world wrapped. */
export interface TreeStats { built: number; unloaded: number; parts: number; shifts: number }

const NO_LEAVES: readonly TreeLeaf[] = [];
const keyOf = (t: PlacedTree, a: number, b: number): string => `${t.i},${t.j},${a},${b}`;

export class TreeField {
  private readonly scene: THREE.Scene;
  readonly layout: TreeLayout;
  private readonly bark: ReadonlyMap<string, THREE.MeshStandardMaterial>;
  private readonly leaves: LeafField | null;
  private readonly leafMat: THREE.MeshStandardMaterial | null;
  private readonly leafGeo: THREE.BufferGeometry | null;
  private readonly leafM = new THREE.Matrix4();
  readonly instances = new Map<string, TreeInstance>();
  readonly stats: TreeStats = { built: 0, unloaded: 0, parts: 0, shifts: 0 };

  /**
   * Args:
   *   scene (THREE.Scene): where trees are added.
   *   layout (TreeLayout): the world's trees.
   *   bark (ReadonlyMap<string, THREE.MeshStandardMaterial>): each scan's bark (tree-bark.ts).
   *   leaves (LeafField | null): optional dynamic canopy leaf field for trees.
   *   leafMat (THREE.MeshStandardMaterial | null): shared leaf blade material when leaves are drawn.
   */
  constructor(
    scene: THREE.Scene,
    layout: TreeLayout,
    bark: ReadonlyMap<string, THREE.MeshStandardMaterial>,
    leaves: LeafField | null = null,
    leafMat: THREE.MeshStandardMaterial | null = null,
  ) {
    this.scene = scene;
    this.layout = layout;
    this.bark = bark;
    this.leaves = leaves;
    this.leafMat = leafMat;
    this.leafGeo = leaves !== null && leafMat !== null ? leafBladeGeometry() : null;
  }

  /** How far the focus is outside twin (a, b) of tree t's footprint. */
  private gap(t: PlacedTree, a: number, b: number, fx: number, fz: number): number {
    return Math.hypot(t.x + a * WORLD_SIZE - fx, t.z + b * WORLD_SIZE - fz) - t.shape.footprint;
  }

  /** Decide which trees should exist around (fx, fz): drop the far ones, start the near ones not yet begun. */
  update(fx: number, fz: number): void {
    for (const [key, inst] of [...this.instances]) {
      if (this.gap(inst.tree, inst.a, inst.b, fx, fz) > LOAD_MARGIN + UNLOAD_SLACK) this.unload(key, inst);
    }
    for (const t of this.layout.trees) for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
      if (this.gap(t, a, b, fx, fz) > LOAD_MARGIN || this.instances.has(keyOf(t, a, b))) continue;
      const group = new THREE.Group();
      group.position.set(t.x + a * WORLD_SIZE, t.y, t.z + b * WORLD_SIZE);
      const treeLeaves = this.leaves !== null ? (this.leaves.byTree.get(t) ?? NO_LEAVES) : NO_LEAVES;
      const leavesMesh = treeLeaves.length > 0 && this.leafGeo !== null && this.leafMat !== null
        ? buildTreeLeafMesh(t, treeLeaves, this.leafGeo, this.leafMat)
        : null;
      if (leavesMesh !== null) group.add(leavesMesh);
      this.scene.add(group);
      this.instances.set(keyOf(t, a, b), {
        tree: t, a, b, group, meshes: [], leavesMesh, leaves: treeLeaves,
        pending: treeParts(t.shape, `tree:${t.i},${t.j}`),
      });
      this.stats.built++;
    }
  }

  /** Build one queued part, of the first tree begun with parts still to build; whether any was left. */
  work(): boolean {
    for (const inst of this.instances.values()) {
      const plan = inst.pending.shift();
      if (!plan) continue;
      const material = this.bark.get(inst.tree.shape.scan.id);
      if (material === undefined) throw new Error(`TREE_BARK_MISSING: no bark for scan ${inst.tree.shape.scan.id}`);
      const mesh = new THREE.Mesh(plan.build(), material);
      mesh.name = plan.name;
      mesh.userData["component"] = plan.component;
      mesh.userData["kind"] = plan.kind;
      // bark takes the shadows of what is near the centipede, and casts none: the sun's shadow map
      // covers 12 units round the centipede (world.ts), so a trunk in it is only ever a window onto its
      // own shadow, edged where the map ends (tests/browser/tree-shadow.test.ts)
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      inst.group.add(mesh);
      inst.meshes.push(mesh);
      this.stats.parts++;
      return true;
    }
    return false;
  }

  /** Every tree around (fx, fz), whole, at once (at load, and in tests). */
  fill(fx: number, fz: number): void {
    this.update(fx, fz);
    while (this.work()) { /* until every part is built */ }
  }

  private unload(key: string, inst: TreeInstance): void {
    this.scene.remove(inst.group);
    for (const m of inst.meshes) m.geometry.dispose();
    if (inst.leavesMesh !== null) inst.leavesMesh.dispose();
    this.instances.delete(key);
    this.stats.unloaded++;
  }

  /** Push updated matrices of any bent or recovering canopy leaves to loaded InstancedMeshes. */
  syncLeaves(): void {
    const cleared: TreeLeaf[] = [];
    for (const inst of this.instances.values()) {
      const mesh = inst.leavesMesh;
      if (mesh === null) continue;
      let dirty = false;
      for (const leaf of inst.leaves) {
        if (!leaf.meshDirty) continue;
        writeLeafMatrix(leaf, this.leafM);
        mesh.setMatrixAt(leaf.slot, this.leafM);
        cleared.push(leaf);
        dirty = true;
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    }
    for (const leaf of cleared) leaf.meshDirty = false;
  }

  /**
   * The world wrapped round by (dx, dz), whole world widths: every built tree moves with it and is
   * now the twin that many widths over.
   */
  shift(dx: number, dz: number): void {
    const da = Math.round(dx / WORLD_SIZE), db = Math.round(dz / WORLD_SIZE);
    const moved = [...this.instances.values()];
    this.instances.clear();
    for (const inst of moved) {
      inst.a += da; inst.b += db;
      inst.group.position.x += dx; inst.group.position.z += dz;
      this.instances.set(keyOf(inst.tree, inst.a, inst.b), inst);
    }
    this.stats.shifts++;
  }

  /** Every tree mesh built so far. */
  meshes(): THREE.Mesh[] { return [...this.instances.values()].flatMap(i => i.meshes); }
}
