/**
 * The house centipede's two pairs of feelers: the antennae, longer than the body and never still
 * (each sweeps and flicks, and a wave runs out along it to the tip, faster when the animal stops to
 * feel about), and the ultimate legs, trailing far behind it like a second pair of antennae. Both
 * are chains of thin articles posed every frame, kept off the ground, the rocks and the trees.
 */
import * as THREE from "three";
import type { Body } from "./body.js";
import { ANTENNA_ARTICLES, BODY, SEGMENTS, ULTIMATE_ARTICLES, segWidth } from "./dimensions.js";
import { rockTopAt, type Obstacle } from "./rocks.js";
import type { Ground } from "./ground.js";
import type { Pose } from "./trail.js";
import { SCALE, type TreeLayout } from "./tree-layout.js";
import { newBarkHit } from "./bark-nearest.js";
import { GRID_RES, METRE, newWallHit } from "./tree-shape.js";
import { clamp } from "./overlay/CursorState.js";
import { at, setBone, smoothstep } from "./util.js";

const ANT_BASE = 0.13, ANT_TAPER = 0.985, ANT_THICK = 0.0135;
const ULT_BASE = 0.155, ULT_TAPER = 0.99, ULT_THICK = 0.012;
const NEAR = 6;                     // rocks further than this from the head or tail are ignored
const FEEL = 1.8;                   // a rock this close to the head draws an antenna toward it
const POINT_EVERY = 4;              // every 4th article's end is kept as a touch point
export const ANTENNA_POINTS = 2 * ANTENNA_ARTICLES / POINT_EVERY;

const _hit = newWallHit(), _bark = newBarkHit();

/**
 * How near bark is looked for round a feeler point once the contact grid has kept it clear: the grid's
 * widest cell (GRID_RES at the largest SCALE, 1.17 units). The grid is sampled at cell middles, so the
 * bark it misses lies within its cell, where bark rises from the soil beside a wall (measured on the
 * contact sweep: antenna points up to 0.1 units in, all within 0.81 of a wall cell).
 */
export const BARK_REACH = GRID_RES * SCALE.hi * METRE;

/**
 * Slide a feeler point off a tree wall if it lies within gap.
 *
 * Args:
 *   trees (TreeLayout): the world's trees.
 *   p (THREE.Vector3): point to keep clear, modified in place.
 *   gap (number): minimum wall clearance.
 *
 * Returns:
 *   boolean: true when p stood inside gap of a wall and was moved out.
 */
export function clearWall(trees: TreeLayout, p: THREE.Vector3, gap: number): boolean {
  const w = trees.wall(p.x, p.z, true, _hit);
  if (w.dist >= gap) return false;
  p.x += w.nx * (gap - w.dist); p.z += w.nz * (gap - w.dist);
  return true;
}

/**
 * Push a feeler point out of any bark mesh triangle within gap.
 *
 * Args:
 *   trees (TreeLayout): the world's trees.
 *   p (THREE.Vector3): point to keep clear, modified in place.
 *   gap (number): minimum bark clearance.
 *
 * Returns:
 *   boolean: true when p stood inside gap of a bark mesh and was moved out.
 */
export function clearBark(trees: TreeLayout, p: THREE.Vector3, gap: number): boolean {
  const b = trees.woodNearest(p.x, p.y, p.z, BARK_REACH, _bark);
  if (b.gap >= gap) return false;
  const out = gap - b.gap;
  p.x += b.nx * out; p.y += b.ny * out; p.z += b.nz * out;
  return true;
}

/**
 * Keep a point clear by gap: slid off a wall (bark too tall or steep to stand on, which no feeler
 * reaches over), lifted over the ground (soil, stone or walkable bark) and any of the rocks, then
 * moved out along the bark's own way out of any bark the grid missed, read from the trees' meshes.
 *
 * Args:
 *   ground (Ground): soil, stones and trees.
 *   rocks (readonly Obstacle[]): nearby boulders.
 *   p (THREE.Vector3): point to keep clear, modified in place.
 *   gap (number): minimum clearance from walls, ground, rocks and bark.
 */
export function clearFeeler(ground: Ground, rocks: readonly Obstacle[], p: THREE.Vector3, gap: number): void {
  clearWall(ground.trees, p, gap);
  p.y = Math.max(p.y, ground.surface(p.x, p.z) + gap, ...rocks.map(r => rockTopAt(r, p.x, p.z) + gap));
  clearBark(ground.trees, p, gap);
}

const nearRocks = (rocks: readonly Obstacle[], x: number, z: number): Obstacle[] =>
  rocks.filter(r => Math.hypot(r.x - x, r.z - z) - r.r < NEAR);

/** What the antennae are posed from. */
export interface AntennaState {
  readonly mesh: THREE.InstancedMesh;
  readonly body: Body;
  readonly headPose: Pose;
  readonly headMat: THREE.Matrix4;
  readonly headQuat: THREE.Quaternion;
  readonly t: number;
  /** The body's speed. */
  readonly v: number;
  /** Written: points spaced out along both antennae, what touches a butterfly. */
  readonly points: readonly THREE.Vector3[];
  /** Written: the two tips. */
  readonly tips: readonly THREE.Vector3[];
}

/** Pose both antennae. */
export function writeAntennae(a: AntennaState): void {
  const hp = a.headPose, t = a.t, v = a.v;
  // stopped, the antennae work hard, sweeping wide and tapping; at a run they stream back a little
  const busy = 1 + 0.9 * (1 - smoothstep(0.1, 0.6, v));
  const stream = smoothstep(1.5, 3.5, v);
  const rocks = nearRocks(a.body.rocks, hp.x, hp.z);
  let near: Obstacle | null = null, nearD = FEEL;
  for (const r of rocks) {
    const d = Math.hypot(r.x - hp.x, r.z - hp.z) - r.r;
    if (d < nearD) { nearD = d; near = r; }
  }
  const rear = a.body.trail.rear;
  [-1, 1].forEach((side, sIdx) => {
    let yaw = side * (0.45 + 0.15 * stream) + 0.4 * Math.sin(t * 2.4 * busy + side * 1.7)
      + 0.18 * Math.sin(t * 5.1 * busy + 2 * side) + 0.07 * Math.sin(t * 11 * busy + side);
    if (near) {
      // feel toward a rock close ahead on its side
      const rel = Math.atan2(near.x - hp.x, near.z - hp.z) - hp.yaw;
      const relW = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (relW * side > -0.2) yaw += clamp(relW - yaw, -0.6, 0.6) * (1 - nearD / FEEL);
    }
    yaw += side * 0.3 * rear;
    let pitch = 0.3 + 0.18 * Math.sin(t * 3.0 * busy + side) + 0.08 * Math.sin(t * 7.3 * busy + side * 0.5)
      + 0.5 * rear - 0.12 * stream;
    _p.set(side * 0.07, 0.06, 0.2).applyMatrix4(a.headMat);
    for (let k = 0; k < ANTENNA_ARTICLES; k++) {
      const len = ANT_BASE * Math.pow(ANT_TAPER, k);
      _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(a.headQuat);
      _n.copy(_p).addScaledVector(_d, len);
      clearFeeler(a.body.ground, rocks, _n, 0.01);
      setBone(a.mesh, sIdx * ANTENNA_ARTICLES + k, _p, _n, ANT_THICK * Math.pow(0.962, k));
      if (k % POINT_EVERY === POINT_EVERY - 1) at(a.points, (sIdx * ANTENNA_ARTICLES + k - POINT_EVERY + 1) / POINT_EVERY).copy(_n);
      _p.copy(_n);
      // a wave travels out along the antenna, larger toward the tip
      const reach = 0.3 + k / ANTENNA_ARTICLES;
      yaw += side * 0.006 + 0.07 * reach * Math.sin(t * 5.2 * busy - k * 0.33 + side * 1.3);
      pitch -= 0.016 + 0.045 * reach * Math.sin(t * 4.1 * busy - k * 0.29 + side * 2.1);
    }
    at(a.tips, sIdx).copy(_p);
  });
  a.mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Pose both ultimate legs: held out behind, a little apart and off the ground; raised and spread in
 * the threat posture.
 *
 * Args:
 *   mesh (THREE.InstancedMesh): their articles.
 *   body (Body): the trunk.
 *   t (number): the clock.
 */
export function writeUltimate(mesh: THREE.InstancedMesh, body: Body, t: number): void {
  const last = SEGMENTS - 1, M = body.segMat(last), q = at(body.segQuats, last), tail = body.seg(last);
  const rocks = nearRocks(body.rocks, tail.x, tail.z);
  const rear = body.trail.rear;
  [-1, 1].forEach((side, sIdx) => {
    let yaw = side * (0.3 + 0.25 * rear + 0.05 * Math.sin(t * 1.3 + side));
    let pitch = 0.16 + 0.35 * rear + 0.04 * Math.sin(t * 1.7 + side);
    _p.set(side * segWidth(last) * 0.55, BODY.hipY, -0.06).applyMatrix4(M);
    for (let k = 0; k < ULTIMATE_ARTICLES; k++) {
      const len = ULT_BASE * Math.pow(ULT_TAPER, k);
      _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(q);
      _n.copy(_p).addScaledVector(_d, len);
      clearFeeler(body.ground, rocks, _n, 0.012);
      setBone(mesh, sIdx * ULTIMATE_ARTICLES + k, _p, _n, ULT_THICK * Math.pow(0.95, k));
      _p.copy(_n);
      yaw += side * 0.004 + 0.03 * Math.sin(t * 2.2 - k * 0.25 + side);
      pitch -= 0.011 - 0.02 * Math.sin(t * 1.8 - k * 0.2 + side);
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
}

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
