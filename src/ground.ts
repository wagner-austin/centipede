/**
 * Everything the centipede, its legs and feelers, the butterflies and the camera touch: the soil, the
 * low stones (stones.ts) and the trees (tree-layout.ts). A foot stands on the highest of soil, stone
 * and walkable bark; the body rides the stones' smoothed field or that bark; a point is inside the
 * ground when it is under that surface or inside the wood. Bark too tall or steep to stand on is wall,
 * kept off as boulders are.
 */
import type * as THREE from "three";
import { StoneField, type Stone } from "./stones.js";
import { terrainHeight } from "./terrain.js";
import type { TreeLayout } from "./tree-layout.js";
import type { BarkHit } from "./bark-nearest.js";
import type { WallHit } from "./tree-shape.js";

export class Ground {
  readonly stones = new StoneField();
  readonly trees: TreeLayout;

  /**
   * Args:
   *   trees (TreeLayout): the world's trees.
   */
  constructor(trees: TreeLayout) { this.trees = trees; }

  /** What a foot stands on at (x, z): soil, a stone's top or walkable bark. */
  surface(x: number, z: number): number {
    return Math.max(terrainHeight(x, z) + this.trees.rise(x, z), this.stones.stoneTop(x, z));
  }

  /** What the body rides on at (x, z): the stones' smoothed field, or walkable bark where it is higher. */
  body(x: number, z: number): number {
    return Math.max(this.stones.body(x, z), terrainHeight(x, z) + this.trees.rise(x, z));
  }

  /** The stone whose top is under (x, z), or null. */
  stoneAt(x: number, z: number): Stone | null { return this.stones.stoneAt(x, z); }

  /**
   * Whether p is in the ground: below the surface plus a whisker (negative: allowed that far in), or
   * inside the wood (TreeLayout.insideWood).
   */
  inside(p: THREE.Vector3, whisker: number): boolean {
    return p.y < this.surface(p.x, p.z) + whisker || this.trees.insideWood(p.x, p.y, p.z, 0);
  }

  /** The nearest wall to (x, z): bark too tall or steep to stand on. */
  wall(x: number, z: number, hit: WallHit): WallHit { return this.trees.wall(x, z, true, hit); }

  /** The nearest bark to p within reach, read from the trees' own meshes (TreeLayout.woodNearest). */
  bark(p: THREE.Vector3, reach: number, hit: BarkHit): BarkHit { return this.trees.woodNearest(p.x, p.y, p.z, reach, hit); }

  /**
   * How far p is clear of the trees' bark: above walkable bark's top, or outside the wood; Infinity
   * where no bark is near. The soil is not bark: a point under bare soil is clear of it.
   */
  barkClearance(p: THREE.Vector3): number {
    const rise = this.trees.rise(p.x, p.z);
    const overRoot = rise > 0 ? p.y - terrainHeight(p.x, p.z) - rise : Infinity;
    return Math.min(overRoot, this.trees.woodGap(p.x, p.y, p.z));
  }
}
