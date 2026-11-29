/**
 * The centipede's trunk as the gait and the meshes read it: the path it rides, the pose and matrix
 * of every segment and back plate along that path, and what of the world is near enough to matter.
 */
import * as THREE from "three";
import { PLATES, SEGMENTS, plateS, segS } from "./dimensions.js";
import type { Ground } from "./ground.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import type { StartPose } from "./start.js";
import { Trail, newPose, poseMatrix, type Pose } from "./trail.js";
import { at } from "./util.js";

const NEAR_ROCKS = 4.5;    // boulders and stems this far from the body's middle can meet a leg

export class Body {
  readonly trail: Trail;
  readonly ground: Ground;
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
   * A body lying straight behind its head.
   *
   * Args:
   *   ground (Ground): soil, stones and trees.
   *   rocks (readonly Obstacle[]): the obstacles, shared with the world.
   *   start (StartPose): where the head is and which way it faces.
   */
  constructor(ground: Ground, rocks: readonly Obstacle[], start: StartPose) {
    this.ground = ground;
    this.rocks = rocks;
    this.trail = new Trail(start.x, start.z, start.heading, ground);
    this.refreshPoses();
    this.findNearRocks();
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

  /**
   * Gather the boulders and stems within a long leg's reach of the body: every obstacle a foot, a
   * landing spot or a leg can meet, so the push-offs and the collision test read these alone, not the
   * world's every obstacle (some 230 of them, which the push-offs once looped over for each of the
   * ninety-odd feet and spots a frame moves; board task a77014ca).
   */
  findNearRocks(): void {
    const mid = this.seg(Math.floor(SEGMENTS / 2));
    this.nearRocks.length = 0;
    for (const r of this.rocks) if (Math.hypot(r.x - mid.x, r.z - mid.z) - r.r < NEAR_ROCKS) this.nearRocks.push(r);
  }

  /** Whether p is under the soil, a stone, walkable bark or a nearby boulder's top (within a whisker), or in the wood. */
  under(p: THREE.Vector3): boolean {
    if (this.ground.inside(p, 0.006)) return true;
    return this.nearRocks.some(r => p.y < rockTopAt(r, p.x, p.z) + 0.006);
  }

  /**
   * Slide a point within a leg's reach of the body horizontally out of any obstacle's footprint. Walls
   * (the trees' bark) need no slide: the head keeps WALL_CLEARANCE off them, farther than any leg reaches.
   */
  offRocks(p: THREE.Vector3): void {
    for (const r of this.nearRocks) {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), min = r.r + 0.035;
      if (d < min) { p.x = r.x + (dx / d) * min; p.z = r.z + (dz / d) * min; }
    }
  }

  /**
   * Slide a point that lies within `reach` of a hip, horizontally, out of any obstacle's footprint
   * and keep it within that reach: pushed straight out from the obstacle's centre as offRocks does,
   * but no farther round the footprint's edge, from the side facing the hip, than where the edge
   * crosses the reach. An edge wholly within the reach leaves the push as it is; one with none of it
   * within the reach (a hip standing inside a wide boulder) sends the point to the edge's nearest
   * place to the hip, still out of reach, for the caller's reach test to refuse.
   *
   * Args:
   *   p (THREE.Vector3): the point, its x and z written.
   *   hip (THREE.Vector3): the hip.
   *   reach (number): how far from the hip, along the ground, the point may lie.
   */
  offRocksWithin(p: THREE.Vector3, hip: THREE.Vector3, reach: number): void {
    for (const r of this.nearRocks) {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), min = r.r + 0.035;
      if (d >= min) continue;
      // angles round the centre from the direction of the hip: the point's, and the most the edge
      // stays within the reach (law of cosines; pi when all of it does, 0 when none of it does)
      const hx = hip.x - r.x, hz = hip.z - r.z, c = Math.hypot(hx, hz);
      const turn = Math.atan2(hx * dz - hz * dx, hx * dx + hz * dz);
      const most = Math.acos(Math.min(1, Math.max(-1, (c * c + min * min - reach * reach) / (2 * c * min))));
      const kept = Math.max(-most, Math.min(most, turn)), cos = Math.cos(kept), sin = Math.sin(kept);
      p.x = r.x + ((hx * cos - hz * sin) / c) * min;
      p.z = r.z + ((hx * sin + hz * cos) / c) * min;
    }
  }
}
