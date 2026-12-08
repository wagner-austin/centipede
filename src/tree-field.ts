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
}

/** How many trees were built and dropped, parts built, and times the world wrapped. */
export interface TreeStats { built: number; unloaded: number; parts: number; shifts: number }

const keyOf = (t: PlacedTree, a: number, b: number): string => `${t.i},${t.j},${a},${b}`;
const TWINS = [-1, 0, 1] as const;

export class TreeField {
  private readonly scene: THREE.Scene;
  readonly layout: TreeLayout;
  private readonly bark: ReadonlyMap<string, THREE.MeshStandardMaterial>;
  readonly instances = new Map<string, TreeInstance>();
  readonly stats: TreeStats = { built: 0, unloaded: 0, parts: 0, shifts: 0 };

  /**
   * Args:
   *   scene (THREE.Scene): where trees are added.
   *   layout (TreeLayout): the world's trees.
   *   bark (ReadonlyMap<string, THREE.MeshStandardMaterial>): each scan's bark (tree-bark.ts).
   */
  constructor(scene: THREE.Scene, layout: TreeLayout, bark: ReadonlyMap<string, THREE.MeshStandardMaterial>) {
    this.scene = scene;
    this.layout = layout;
    this.bark = bark;
  }

  /** How far the focus is outside twin (a, b) of tree t's footprint. */
  private gap(t: PlacedTree, a: number, b: number, fx: number, fz: number): number {
    return Math.hypot(t.x + a * WORLD_SIZE - fx, t.z + b * WORLD_SIZE - fz) - t.shape.footprint;
  }

  /** Decide which trees should exist around (fx, fz): drop at most one far tree per frame, and start near ones not yet begun. */
  update(fx: number, fz: number): void {
    for (const [key, inst] of this.instances) {
      if (this.gap(inst.tree, inst.a, inst.b, fx, fz) > LOAD_MARGIN + UNLOAD_SLACK) {
        this.unload(key, inst);
        break;
      }
    }
    for (const t of this.layout.trees) for (const a of TWINS) for (const b of TWINS) {
      if (this.gap(t, a, b, fx, fz) > LOAD_MARGIN) continue;
      const key = keyOf(t, a, b);
      if (this.instances.has(key)) continue;
      const group = new THREE.Group();
      group.position.set(t.x + a * WORLD_SIZE, t.y, t.z + b * WORLD_SIZE);
      this.scene.add(group);
      this.instances.set(key, { tree: t, a, b, group, meshes: [], pending: treeParts(t.shape, `tree:${t.i},${t.j}`) });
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
    this.instances.delete(key);
    this.stats.unloaded++;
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
