/**
 * The invariants a walk keeps, measured once a frame into the statistics: every number finite, no
 * knee over a neighbouring plate, feet on the surface and out of rocks, no leg inside the ground or a
 * tree's bark, the body clear of boulders and walls and its belly above the surface, and the head off
 * its own body. Feet and belly are measured along their stance by the surface query the gait sets
 * feet down by (Body.over, board task 389b1076 A3), so on bark as on the floor.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { BODY, BUG_SCALE, SEGMENTS, segWidth } from "./dimensions.js";
import type { Leg } from "./gait.js";
import { legReach } from "./leg-pose.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import type { BugStats } from "./stats.js";
import type { Stone } from "./stones.js";
import { newWallHit } from "./tree-shape.js";

const _v = new THREE.Vector3();
const _hit = newWallHit();
/**
 * How far along its stance a belly point is measured from: five times the body's height (0.4), so a
 * segment sunk well past its own height still reads its depth.
 */
const BELLY_REACH = 2;

/**
 * The lesser of `least` and how far (x, z) stands outside rock r's footprint, less `margin`: what
 * Math.min(least, Math.hypot(x - r.x, z - r.z) - r.r - margin) gives. A point is never nearer the
 * rock's middle than it is along x alone, so a rock that part alone holds farther than `least` is
 * answered without its distance: all but the few rocks beside the body, of the world's two hundred
 * odd asked about for every foot and segment each frame (board task 106f2db8).
 */
const leastGap = (least: number, r: Obstacle, x: number, z: number, margin: number): number =>
  Math.abs(x - r.x) - r.r - margin > least ? least : Math.min(least, Math.hypot(x - r.x, z - r.z) - r.r - margin);

/** The stretch of x some points lie along: none yet from Infinity down to -Infinity. */
interface Span { lo: number; hi: number }

/** The stretches the frame's feet, knees and segments lie along. */
const _feet: Span = { lo: Infinity, hi: -Infinity }, _knees: Span = { lo: Infinity, hi: -Infinity }, _segs: Span = { lo: Infinity, hi: -Infinity };

/** Widen a stretch to take in x. */
const widen = (span: Span, x: number): void => {
  span.lo = Math.min(span.lo, x);
  span.hi = Math.max(span.hi, x);
};

/**
 * How far rock r's footprint stands off a stretch of x, along x alone: no more than it stands off any
 * point of the stretch that way, and 0 or less where it reaches into the stretch. Not a number where
 * the stretch holds a point that is not one, which every comparison then takes as not far.
 */
const offAlongX = (r: Obstacle, span: Span): number => Math.max(span.lo - r.x, r.x - span.hi) - r.r;

/** The belly's sample points in a segment's frame, scaled by its half-width w. */
export const bellyPoints = (w: number): readonly [number, number, number][] => {
  const belly = BODY.sterniteY - BODY.sterniteHalfThick * 0.6;
  return [[0, belly, 0], [0, belly, 0.15 * BUG_SCALE], [0, belly, -0.15 * BUG_SCALE], [0.65 * w, belly + 0.015 * BUG_SCALE, 0], [-0.65 * w, belly + 0.015 * BUG_SCALE, 0]];
};

/**
 * Measure one frame.
 *
 * Args:
 *   stats (BugStats): updated.
 *   body (Body): the trunk and the world under it.
 *   legs (readonly Leg[]): the legs.
 *   lastStone (Stone | null): the stone the head was on last frame.
 *
 * Returns:
 *   Stone | null: the stone the head is on now.
 */
export function measure(stats: BugStats, body: Body, legs: readonly Leg[], lastStone: Stone | null): Stone | null {
  const s = stats, tr = body.trail, g = body.ground;
  s.frames++;
  if (!Number.isFinite(tr.head.x + tr.head.z + tr.heading)) s.nonFinite++;
  for (const span of [_feet, _knees, _segs]) { span.lo = Infinity; span.hi = -Infinity; }
  for (const leg of legs) {
    if (!Number.isFinite(leg.foot.x + leg.foot.y + leg.foot.z + leg.knee.x)) s.nonFinite++;
    // a knee lying over a neighbouring segment's back plate means the leg crossed the body
    for (const j of [leg.i - 1, leg.i + 1]) {
      if (j < 0 || j >= SEGMENTS) continue;
      // the knee's place across and along the segment, in the segment's own frame
      const p = body.seg(j), dx = leg.knee.x - p.x, dy = leg.knee.y - p.y, dz = leg.knee.z - p.z;
      const lx = dx * p.right.x + dy * p.right.y + dz * p.right.z, lz = dx * p.fwd.x + dy * p.fwd.y + dz * p.fwd.z;
      if (Math.abs(lx) < segWidth(j) * 0.95 && Math.abs(lz) < 0.2 * BUG_SCALE) s.kneeOverPlate++;
    }
    // a foot's clearance is its height over the surface along its leg's stance, as the gait sets it
    // down (Body.over)
    s.minFootGround = Math.min(s.minFootGround, body.over(leg.foot, body.stance(leg.i), legReach(leg.i)));
    widen(_feet, leg.foot.x);
    widen(_knees, leg.knee.x);
    // femur and tibia sampled along their length: none of it may be inside soil, stone or bark
    const inside = [0.35, 0.7, 1].some(f =>
      g.inside(_v.lerpVectors(leg.hip, leg.knee, f), -0.005) || g.inside(_v.lerpVectors(leg.knee, leg.ankle, f), -0.005));
    if (inside) s.legInSurface++;
  }
  for (const p of body.segPoses) {
    widen(_segs, p.x);
    s.minBodyWall = Math.min(s.minBodyWall, g.trees.wall(p.x, p.z, true, _hit).dist);
  }
  // every rock in the world is asked about every foot, knee and segment. One standing farther off all
  // the feet along x alone than the least gap any foot has had, and its radius or more off every knee
  // that way, changes neither reading, nor does one that far off every segment, so each is passed in
  // one look: all but the few rocks beside the body (board task 106f2db8)
  const plate = 0.28 * BUG_SCALE;
  for (const r of body.rocks) {
    if (!(offAlongX(r, _feet) > s.minFootRock && offAlongX(r, _knees) >= 0)) {
      for (const leg of legs) {
        s.minFootRock = leastGap(s.minFootRock, r, leg.foot.x, leg.foot.z, 0);
        if (leg.knee.y < rockTopAt(r, leg.knee.x, leg.knee.z)) s.kneeInRock++;
      }
    }
    if (!(offAlongX(r, _segs) - plate > s.minBodyRock)) for (const p of body.segPoses) s.minBodyRock = leastGap(s.minBodyRock, r, p.x, p.z, plate);
  }
  // the belly (sternites) and the sides of the plates must stay out of soil, stone and bark: how deep
  // each point lies under the surface along its segment's stance (Body.over), up to BELLY_REACH
  let depth = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const up = body.stance(i);
    for (const [lx, ly, lz] of bellyPoints(segWidth(i))) {
      _v.set(lx, ly, lz).applyMatrix4(body.segMat(i));
      // Body.over is negative only inside the ground, so points outside it never raise belly depth
      if (g.inside(_v, 0)) depth = Math.max(depth, -body.over(_v, up, BELLY_REACH));
    }
  }
  s.maxBellyDepth = Math.max(s.maxBellyDepth, depth);
  if (depth > 0.01) s.bellyClip++;
  const stone = g.stones.stoneAt(tr.head.x, tr.head.z);
  if (stone) {
    s.headOnStone++;
    if (stone !== lastStone) s.stonesClimbed++;
  }
  for (const p of body.segPoses.slice(6)) s.minSelf = Math.min(s.minSelf, Math.hypot(p.x - tr.head.x, p.z - tr.head.z));
  return stone;
}
