/**
 * The centipede's trunk as the gait and the meshes read it: the path it rides, the pose and matrix
 * of every segment and back plate along that path, and what of the world is near enough to matter.
 */
import * as THREE from "three";
import { BUG_SCALE, PLATES, SEGMENTS, plateS, segS } from "./dimensions.js";
import { floorNear } from "./floor.js";
import type { Ground } from "./ground.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import { stanceUp } from "./leg-pose.js";
import type { StartPose } from "./start.js";
import { Surface, newCastHit, newSurfaceHit, type CastHit } from "./surface.js";
import { Trail, newPose, poseMatrix, type Point3, type Pose } from "./trail.js";
import { held } from "./util.js";

const NEAR_ROCKS = 4.5 * BUG_SCALE;    // boulders and stems this far from the body's middle can meet a leg
/** How far inside the surface nearest a spot in the solid the line a leg reaches along for it ends. */
export const NEAR_ENTRY = 0.05;
/** The whisker under judges by: a point this far over the ground, or outside the wood, is under it still. */
const UNDER = 0.006;
/** More than the rounding of a leg's points worked along its bones, and far less than any gap. */
const ROUNDING = 1e-9;

export class Body {
  readonly trail: Trail;
  readonly ground: Ground;
  /** The ground's exposed surface, which the path lies on and the feet are set down on. */
  readonly surface: Surface;
  readonly rocks: readonly Obstacle[];
  readonly segPoses: Pose[] = Array.from({ length: SEGMENTS }, newPose);
  readonly segMats: THREE.Matrix4[] = Array.from({ length: SEGMENTS }, () => new THREE.Matrix4());
  readonly segQuats: THREE.Quaternion[] = Array.from({ length: SEGMENTS }, () => new THREE.Quaternion());
  readonly platePoses: Pose[] = Array.from({ length: PLATES }, newPose);
  readonly plateMats: THREE.Matrix4[] = Array.from({ length: PLATES }, () => new THREE.Matrix4());
  readonly plateQuats: THREE.Quaternion[] = Array.from({ length: PLATES }, () => new THREE.Quaternion());
  /** Each segment's legs' up (stanceUp of its pose's up), refreshed with the poses. */
  readonly stances: THREE.Vector3[] = Array.from({ length: SEGMENTS }, () => new THREE.Vector3());
  /** The obstacles within reach of a leg, refreshed each frame by findNearRocks. */
  readonly nearRocks: Obstacle[] = [];
  private readonly ray = new THREE.Ray();
  private readonly hit = newCastHit();
  private readonly near = newSurfaceHit();
  /** keepOut's entry, apart from drop's, whose hit a caller keeps as its foot's contact. */
  private readonly reached = newCastHit();
  /** over's entry, apart from drop's, so reading a height never rewrites a foot's contact. */
  private readonly height = newCastHit();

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
    this.surface = new Surface(ground);
    this.trail = new Trail({ x: start.x, y: ground.body(start.x, start.z), z: start.z }, start.heading, this.surface);
    this.refreshPoses();
    this.findNearRocks();
  }

  /** Segment i's pose. */
  seg(i: number): Pose { return held(this.segPoses[i], i, this.segPoses.length); }

  /** Segment i's matrix. */
  segMat(i: number): THREE.Matrix4 { return held(this.segMats[i], i, this.segMats.length); }

  /** Segment i's legs' up. */
  stance(i: number): THREE.Vector3 { return held(this.stances[i], i, this.stances.length); }

  /** Pose every segment and plate from the trail. */
  refreshPoses(): void {
    for (let i = 0; i < SEGMENTS; i++) {
      const p = this.trail.pose(segS(i), held(this.segPoses[i], i, this.segPoses.length));
      poseMatrix(p, held(this.segMats[i], i, this.segMats.length), held(this.segQuats[i], i, this.segQuats.length));
      stanceUp(p.ground, held(this.stances[i], i, this.stances.length));
    }
    for (let k = 0; k < PLATES; k++) {
      poseMatrix(this.trail.pose(plateS(k), held(this.platePoses[k], k, this.platePoses.length)), held(this.plateMats[k], k, this.plateMats.length), held(this.plateQuats[k], k, this.plateQuats.length));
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
    for (const r of this.rocks) {
      // one this far off along x alone is no nearer, and is passed without its distance
      if (Math.abs(r.x - mid.x) - r.r >= NEAR_ROCKS) continue;
      if (Math.hypot(r.x - mid.x, r.z - mid.z) - r.r >= NEAR_ROCKS) continue;
      if (mid.y - (r.y + held(r.env[0], 0, r.env.length)) >= NEAR_ROCKS) continue;
      this.nearRocks.push(r);
    }
  }

  /**
   * Where a point a leg reaches for meets the surface, as the foot is set on it: the first entry
   * (Surface.cast) of the ray down `up` from `rise` above the point to `rise` under it, so the surface
   * the leg stands on whichever way it faces. Where that start lies in the solid (a spot inside a
   * trunk, or under a root), it is the first entry of the line from the segment's centre `from` to
   * that end under the point instead: where the leg reaching for its spot first meets the bark, or the
   * soil under the root. The end lies in the solid wherever the surface is within `rise` of the point,
   * so from outside it either line enters. Off the floor (a stance not straight up), where the point
   * itself lies in the wood, as the spot of a leg beside bark that stands across the body's way, the
   * same line runs instead to NEAR_ENTRY inside the exposed surface nearest the point (Surface.nearest,
   * whose wood is the ground's; in a stone it reads the stones' smoothed field, not their tops):
   * the leg reaches for the bark its spot is in, not a reach under it, where the line meets what the
   * body stands on under the hip and no leg can stand (board task 389b1076). A point deeper in than
   * `rise` has no foothold.
   *
   * Args:
   *   p (THREE.Vector3): the point.
   *   up (THREE.Vector3): the leg's unit stance (stanceUp).
   *   from (Point3): the centre of the segment the leg hangs from, outside the solid.
   *   rise (number): how far above and under the point along `up` the drop runs: the leg's full reach,
   *     as far over or under its spot as a foot can stand.
   *   out (THREE.Vector3): written, on the surface, when the point is set down.
   *
   * Returns:
   *   CastHit | null: where the line met the surface, its contact the foot keeps (the body's own
   *     entry, rewritten by its next drop); null where no surface lies within `rise` of the point
   *     along it, as past a branch's edge, and out is left as it was.
   *
   * Raises:
   *   Error: SURFACE_CAST_INSIDE from a segment centre in the solid (Surface.cast).
   */
  drop(p: THREE.Vector3, up: THREE.Vector3, from: Point3, rise: number, out: THREE.Vector3): CastHit | null {
    const ray = this.ray;
    ray.origin.copy(p).addScaledVector(up, rise);
    const buried = this.ground.inside(ray.origin, 0);
    if (buried) {
      if (up.y < 1 && this.ground.trees.insideWood(p.x, p.y, p.z, 0)) {
        const near = this.surface.nearest(p.x, p.y, p.z, Infinity, this.near);
        if (-near.gap > rise) return null;
        ray.direction.set(near.x - near.nx * NEAR_ENTRY, near.y - near.ny * NEAR_ENTRY, near.z - near.nz * NEAR_ENTRY);
      } else ray.direction.copy(p).addScaledVector(up, -rise);
      ray.origin.set(from.x, from.y, from.z);
      ray.direction.sub(ray.origin);
    } else ray.direction.copy(up).negate();
    // the line from the segment runs to its end in t 1; the drop runs rise over to rise under, 2 rise
    const hit = this.surface.cast(ray, buried ? 1 : 2 * rise, this.hit);
    if (hit !== null) out.set(hit.x, hit.y, hit.z);
    return hit;
  }

  /**
   * How far p stands out of the ground along up, read on p's own line along up: a raised foot's
   * height, which a swing lifts it by (Gait.swing, Gait.stepClearance), and a buried point's depth.
   * Out of the ground, its height over the first surface under it on that line (Surface.cast),
   * Infinity where none lies within `rise` (farther out than any floor a raised foot is held above).
   * In the ground, negative: where the line is out of the ground a reach over p, how far under the
   * first surface that line meets coming down to p; where it is buried there too (in a cap over a
   * climbed face, or a trunk beside the floor's foot), p in the wood is as deep as the exposed surface
   * nearest it is far (Surface.nearest, whose wood is the ground's), and p in the soil or a stone is
   * as deep as it lies under their top over it (StoneField.surface, the ground's own; Surface.nearest
   * reads the stones' smoothed body field instead, under a stone's top beside its edge). Either is no
   * deeper than the way out along up. Never the height over a foothold drop sets off p's own line,
   * which says nothing of how high p stands (board task 389b1076, Codex's message 6351: p 0.3 in a
   * cap read as on its underside).
   *
   * Args:
   *   p (THREE.Vector3): the point.
   *   up (THREE.Vector3): the leg's unit stance.
   *   rise (number): how far along up the surface is looked for: the leg's full reach.
   *
   * Returns:
   *   number: the height, negative in the ground.
   *
   * Raises:
   *   Error: SURFACE_NEAREST_UNRESOLVED as Surface.nearest raises it.
   */
  over(p: THREE.Vector3, up: THREE.Vector3, rise: number): number {
    const ray = this.ray, ground = this.ground;
    // on the level floor with no wood within reach along up, the vertical ray meets only soil or stones
    if (up.y === 1 && !ground.trees.mayHoldWood(p.x, p.y, p.z, rise)) {
      const h = p.y - ground.stones.surface(p.x, p.z);
      return h > rise ? Infinity : h;
    }
    // how far over p the line down starts: at p out of the ground, a reach over it in the ground
    let back = 0;
    ray.origin.copy(p);
    if (ground.inside(p, 0)) {
      back = rise;
      ray.origin.addScaledVector(up, rise);
      if (ground.inside(ray.origin, 0)) {
        return ground.trees.insideWood(p.x, p.y, p.z, 0) ? this.surface.nearest(p.x, p.y, p.z, Infinity, this.near).gap : p.y - ground.stones.surface(p.x, p.z);
      }
    }
    ray.direction.copy(up).negate();
    const hit = this.surface.cast(ray, rise, this.height);
    return hit === null ? Infinity : hit.t - back;
  }

  /**
   * How far p must rise along up to stand at least `need` clear of the ground, identical to
   * Math.max(0, need - this.over(p, up, rise)): outside the ground any surface farther than `need`
   * leaves zero lift, so the ray only casts to min(rise, need).
   */
  liftOver(p: THREE.Vector3, up: THREE.Vector3, rise: number, need: number): number {
    const ground = this.ground;
    if (up.y === 1 && !ground.trees.mayHoldWood(p.x, p.y, p.z, rise)) {
      const h = p.y - ground.stones.surface(p.x, p.z);
      return h > rise ? 0 : Math.max(0, need - h);
    }
    if (ground.inside(p, 0)) return Math.max(0, need - this.over(p, up, rise));
    const ray = this.ray;
    ray.origin.copy(p);
    ray.direction.copy(up).negate();
    const hit = this.surface.cast(ray, Math.min(rise, need), this.height);
    return hit === null ? 0 : Math.max(0, need - hit.t);
  }

  /** Whether p is under the soil, a stone, walkable bark or a nearby boulder's top (within a whisker), or in the wood. */
  under(p: THREE.Vector3): boolean {
    return this.ground.inside(p, UNDER) || this.underRock(p);
  }

  /**
   * under, for a point of a ball whose bounds are known, so that only what they leave open is worked:
   * the wood alone for a point at or over the highest the floor stands about it, and the soil, the
   * stones and the boulders alone where no wood may be about. A leg's every point is asked this way,
   * its bounds worked once round its knee (leg-pose.ts legInside; board task 106f2db8).
   *
   * Args:
   *   p (THREE.Vector3): the point.
   *   floor (number): floorAbout of a ball that holds p; a point under it, or one it is not a number
   *     for, is asked about the floor.
   *   wood (boolean): woodAbout of a ball that holds p.
   *
   * Returns:
   *   boolean: what under answers for p.
   */
  underBy(p: THREE.Vector3, floor: number, wood: boolean): boolean {
    if (p.y >= floor) return wood && this.ground.trees.insideWood(p.x, p.y, p.z, UNDER);
    return wood ? this.under(p) : this.ground.underTop(p, UNDER) || this.underRock(p);
  }

  /** Whether p is under a nearby boulder's top, within under's whisker. */
  private underRock(p: THREE.Vector3): boolean {
    return this.nearRocks.some(r => p.y < rockTopAt(r, p.x, p.z) + UNDER);
  }

  /**
   * Whether a tree's wood may come within `about` of p, or under's whisker more. False certifies that
   * no point within `about` of p is in the wood or that whisker from it (TreeLayout.mayHoldWood, which
   * answers for a ball no wider than woodReach, as woodSegmentClear asks it), so underBy leaves the
   * wood out for every one of them: a leg's points are asked about the wood once, round its knee, and
   * on the open floor not again (board task 106f2db8).
   *
   * Args:
   *   p (THREE.Vector3): the ball's middle.
   *   about (number): its radius.
   *
   * Returns:
   *   boolean: false only where no wood comes that near.
   */
  woodAbout(p: Point3, about: number): boolean {
    const trees = this.ground.trees, reach = about + UNDER + ROUNDING;
    return !(reach <= trees.woodReach) || trees.mayHoldWood(p.x, p.y, p.z, reach);
  }

  /**
   * A height at or over which no point within `about` of p is under the soil, a stone or a nearby
   * boulder: floorNear's bound over that far round it, under's whisker more and ROUNDING for the sums.
   * A point that high is under only by the wood (underBy), so the soil and the stones are worked once
   * for a leg and not for each of its points over them (board task 106f2db8). Not a number where p or
   * `about` is not one, which no point is at or over.
   *
   * Args:
   *   p (THREE.Vector3): the ball's middle.
   *   about (number): its radius.
   *
   * Returns:
   *   number: that height.
   */
  floorAbout(p: THREE.Vector3, about: number): number {
    return floorNear(this.ground.stones, this.nearRocks, p.x, p.z, about + ROUNDING) + UNDER + ROUNDING;
  }

  /**
   * Slide a point within a leg's reach of the body horizontally out of any obstacle's footprint. When
   * `p` lies exactly at an obstacle's centre, pushes out toward `from` (the segment or hip), or along
   * +x when `from` also lies at that centre. On the floor the trees' bark needs no slide: the
   * autopilot's head keeps WALL_CLEARANCE off it, and a player's head that meets it climbs it; off
   * the floor keepOut keeps a raised foot off bark.
   *
   * Args:
   *   p (THREE.Vector3): the point, its x and z written.
   *   from (Point3): reference point (segment centre or hip) defining the push direction at d === 0.
   */
  offRocks(p: THREE.Vector3, from: Point3): void {
    for (const r of this.nearRocks) {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), min = r.r + 0.035;
      if (d >= min) continue;
      let nx: number, nz: number;
      if (d > 0) {
        nx = dx / d; nz = dz / d;
      } else {
        const fx = from.x - r.x, fz = from.z - r.z, fd = Math.hypot(fx, fz);
        if (fd > 0) { nx = fx / fd; nz = fz / fd; } else { nx = 1; nz = 0; }
      }
      p.x = r.x + nx * min; p.z = r.z + nz * min;
    }
  }

  /**
   * Cast horizontally inward from an out-in-air side spot toward the twig core under `spine`,
   * letting a leg grip the side or underside of a narrow upper branch whose width is smaller than
   * the leg's downward drop spread.
   */
  wrap(from: THREE.Vector3, spine: Point3, up: THREE.Vector3, depth: number, out: THREE.Vector3): CastHit | null {
    const ray = this.ray;
    ray.origin.copy(from).addScaledVector(up, -depth);
    if (this.ground.inside(ray.origin, 0)) return null;
    ray.direction.set(spine.x, spine.y, spine.z).addScaledVector(up, -depth).sub(ray.origin);
    if (ray.direction.lengthSq() < 1e-12) return null;
    const hit = this.surface.cast(ray, 1, this.hit);
    if (hit !== null) out.set(hit.x, hit.y, hit.z);
    return hit;
  }

  /**
   * Keep a raised foot on the segment's side of the surface whenever off the floor or near bark:
   * where the line from the segment's centre `from` to the point first enters the ground
   * (Surface.cast) short of it, the point is set back along that line to `clear` short of the entry,
   * as a leg reaching for it first meets the bark. That is the bark standing across the stance, which
   * the lift along it (Body.over) never moves a foot off: beside a crease or trunk flare.
   *
   * Args:
   *   p (THREE.Vector3): the point, written.
   *   up (THREE.Vector3): the leg's unit stance.
   *   from (Point3): the centre of the segment the leg hangs from.
   *   clear (number): how far short of the entry the point is set, along the line.
   */
  keepOut(p: THREE.Vector3, up: THREE.Vector3, from: Point3, clear: number): void {
    if (up.y >= 1 && !this.ground.trees.mayHoldWood(p.x, p.y, p.z, clear)) return;
    const ray = this.ray;
    ray.origin.set(from.x, from.y, from.z);
    if (this.ground.inside(ray.origin, 0)) return;
    ray.direction.copy(p).sub(ray.origin);
    const hit = this.surface.cast(ray, 1, this.reached);
    if (hit !== null) p.copy(ray.origin).addScaledVector(ray.direction, Math.max(0, hit.t - clear / ray.direction.length()));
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
