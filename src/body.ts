/**
 * The centipede's trunk as the gait and the meshes read it: the path it rides, the pose and matrix
 * of every segment and back plate along that path, and what of the world is near enough to matter.
 */
import * as THREE from "three";
import { PLATES, SEGMENTS, plateS, segS } from "./dimensions.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import type { StoneField } from "./stones.js";
import { Trail, newPose, poseMatrix, type Pose } from "./trail.js";
import { at } from "./util.js";

const NEAR_ROCKS = 4.5;    // boulders and stems this far from the body's middle can meet a leg

export class Body {
  readonly trail: Trail;
  readonly ground: StoneField;
  readonly rocks: readonly Obstacle[];
  readonly segPoses: Pose[] = Array.from({ length: SEGMENTS }, newPose);
  readonly segMats: THREE.Matrix4[] = Array.from({ length: SEGMENTS }, () => new THREE.Matrix4());
  readonly segQuats: THREE.Quaternion[] = Array.from({ length: SEGMENTS }, () => new THREE.Quaternion());
  readonly platePoses: Pose[] = Array.from({ length: PLATES }, newPose);
  readonly plateMats: THREE.Matrix4[] = Array.from({ length: PLATES }, () => new THREE.Matrix4());
  readonly plateQuats: THREE.Quaternion[] = Array.from({ length: PLATES }, () => new THREE.Quaternion());
  /** The obstacles within reach of a leg, refreshed each frame by findNearRocks. */
  readonly nearRocks: Obstacle[] = [];

  /**
   * A body lying straight along -z from a head at the origin.
   *
   * Args:
   *   ground (StoneField): soil and stones.
   *   rocks (readonly Obstacle[]): the obstacles, shared with the world.
   */
  constructor(ground: StoneField, rocks: readonly Obstacle[]) {
    this.ground = ground;
    this.rocks = rocks;
    this.trail = new Trail(0, 0, 0, ground);
    this.refreshPoses();
  }

  /** Segment i's pose. */
  seg(i: number): Pose { return at(this.segPoses, i); }

  /** Segment i's matrix. */
  segMat(i: number): THREE.Matrix4 { return at(this.segMats, i); }

  /** Pose every segment and plate from the trail. */
  refreshPoses(): void {
    for (let i = 0; i < SEGMENTS; i++) {
      poseMatrix(this.trail.pose(segS(i), at(this.segPoses, i)), at(this.segMats, i), at(this.segQuats, i));
    }
    for (let k = 0; k < PLATES; k++) {
      poseMatrix(this.trail.pose(plateS(k), at(this.platePoses, k)), at(this.plateMats, k), at(this.plateQuats, k));
    }
  }

  /** Gather the boulders and stems within a long leg's reach of the body. */
  findNearRocks(): void {
    const mid = this.seg(Math.floor(SEGMENTS / 2));
    this.nearRocks.length = 0;
    for (const r of this.rocks) if (Math.hypot(r.x - mid.x, r.z - mid.z) - r.r < NEAR_ROCKS) this.nearRocks.push(r);
  }

  /** Whether p is under the soil, a stone or a nearby boulder's top (within a whisker). */
  under(p: THREE.Vector3): boolean {
    if (p.y < this.ground.surface(p.x, p.z) + 0.006) return true;
    return this.nearRocks.some(r => p.y < rockTopAt(r, p.x, p.z) + 0.006);
  }

  /** Slide a point horizontally out of any obstacle's footprint. */
  offRocks(p: THREE.Vector3): void {
    for (const r of this.rocks) {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), min = r.r + 0.035;
      if (d < min) { p.x = r.x + (dx / d) * min; p.z = r.z + (dz / d) * min; }
    }
  }
}
