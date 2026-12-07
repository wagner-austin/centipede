/**
 * Everything the centipede, its legs and feelers, the butterflies and the camera touch: the soil, the
 * low stones (stones.ts) and the trees (tree-layout.ts). A foot stands on the highest of soil, stone
 * and walkable bark; the body rides the stones' smoothed field or that bark; a point is inside the
 * ground when it is under that surface or inside the wood. Bark too tall or steep to stand on is wall,
 * kept off as boulders are.
 */
import type * as THREE from "three";
import { StoneField } from "./stones.js";
import { terrainHeight } from "./terrain.js";
import { LeafField } from "./tree-leaves.js";
import type { TreeLayout } from "./tree-layout.js";

export class Ground {
  readonly stones = new StoneField();
  readonly trees: TreeLayout;
  readonly leaves: LeafField;

  /**
   * Args:
   *   trees (TreeLayout): the world's trees.
   *   leaves (LeafField): the trees' dynamic canopy leaves (empty when omitted).
   */
  constructor(trees: TreeLayout, leaves: LeafField = new LeafField([])) {
    this.trees = trees;
    this.leaves = leaves;
  }

  /** What a foot stands on at (x, z): soil, a stone's top or walkable bark. */
  surface(x: number, z: number): number {
    return Math.max(terrainHeight(x, z) + this.trees.rise(x, z), this.stones.stoneTop(x, z));
  }

  /** What the body rides on at (x, z): the stones' smoothed field, or walkable bark where it is higher. */
  body(x: number, z: number): number {
    return Math.max(this.stones.body(x, z), terrainHeight(x, z) + this.trees.rise(x, z));
  }

  /**
   * Whether p is in the ground, within a whisker (negative: allowed that far in): below the soil or a
   * stone's top plus the whisker, or nearer the wood than the whisker outside it, or deeper in. The
   * solids are Surface.cast's, and the whisker is the same over each: a root's top is the wood's,
   * never a height filling the open space under it, and bark a foot climbs is no other solid than bark
   * it stands on (board task 389b1076).
   */
  inside(p: THREE.Vector3, whisker: number): boolean {
    return this.underTop(p, whisker) || this.trees.insideWood(p.x, p.y, p.z, whisker);
  }

  /** Whether p is below the soil or a stone's top plus the whisker: inside, less the wood. */
  underTop(p: THREE.Vector3, whisker: number): boolean {
    return p.y < this.stones.surface(p.x, p.z) + whisker;
  }

  /**
   * How far p is clear of the trees' bark: above walkable bark's top, or outside the wood; where no
   * bark is near, Infinity outside the wood and -Infinity deep in it (TreeLayout.woodGap). The soil is
   * not bark: a point under bare soil is clear of it.
   */
  barkClearance(p: THREE.Vector3): number {
    const rise = this.trees.rise(p.x, p.z);
    const overRoot = rise > 0 ? p.y - terrainHeight(p.x, p.z) - rise : Infinity;
    return Math.min(overRoot, this.trees.woodGapWithin(p.x, p.y, p.z, 1));
  }
}
