/** Bark contact for flexible feelers, using the same mesh-distance query as the climbing surface. */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import type { TreeLayout } from "./tree-layout.js";

const hit = newBarkHit();
/** One quarter of the rope's 0.004 margin; even the tolerated boundary stays outside its tube. */
const TOLERANCE = 0.001;

/**
 * Whether a whole tube of radius `gap` around [p, p + len * d] stands outside wood, read directly
 * from the trees' triangle hashes (TreeLayout.woodSegmentClear).
 */
export function barkClear(trees: TreeLayout, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  return trees.woodSegmentClear(p.x, p.y, p.z, p.x + d.x * len, p.y + d.y * len, p.z + d.z * len, gap);
}

/**
 * Put a point gap outside the wood along its nearest exposed face's normal, relaxing up to 6 passes
 * so a socket or joint in a concave branch crotch clears every adjacent bark face.
 */
export function restOnBark(trees: TreeLayout, p: THREE.Vector3, gap: number): boolean {
  let moved = false;
  for (let pass = 0; pass < 6; pass++) {
    if (!trees.mayHoldWood(p.x, p.y, p.z, gap) || trees.woodSignedLower(p.x, p.y, p.z, gap) >= gap) break;
    let b = trees.woodNearest(p.x, p.y, p.z, gap, null, hit);
    if (b.gap === Infinity) {
      if (!trees.insideWood(p.x, p.y, p.z, 0)) break;
      b = trees.woodNearest(p.x, p.y, p.z, Infinity, null, hit);
      if (b.gap === Infinity) throw new RangeError("FEELER_DEEP_IN_WOOD: no nearby face can release this endpoint");
    }
    if (b.gap >= gap) break;
    p.x += b.nx * (gap - b.gap); p.y += b.ny * (gap - b.gap); p.z += b.nz * (gap - b.gap);
    moved = true;
  }
  return moved;
}

/** An article-clearance predicate, including the soil, stones and rocks as well as bark. */
export interface TubeClear { (dir: THREE.Vector3): boolean }

/**
 * Search candidate directions for the least clear turn from `d`, writing the winning unit direction
 * to `chosen` and returning its angle from `d` (or `Infinity` when none clears).
 */
function searchTurn(
  d: THREE.Vector3, len: number, clear: TubeClear,
  directions: readonly THREE.Vector3[], chosen: THREE.Vector3,
): number {
  let best = Infinity;
  const candidate = new THREE.Vector3(), rotation = new THREE.Quaternion(), part = new THREE.Quaternion();
  const tipStop = TOLERANCE / 4;
  for (const toward of directions) {
    const span = d.angleTo(toward);
    let lo = 0, hi = best < span ? best / span : 1;
    rotation.setFromUnitVectors(d, toward);
    candidate.copy(d).applyQuaternion(part.identity().slerp(rotation, hi));
    if (!clear(candidate)) continue;
    while ((hi - lo) * span * len > tipStop) {
      const mid = (lo + hi) / 2;
      candidate.copy(d).applyQuaternion(part.identity().slerp(rotation, mid));
      if (clear(candidate)) hi = mid; else lo = mid;
    }
    candidate.copy(d).applyQuaternion(part.identity().slerp(rotation, hi));
    const angle = d.angleTo(candidate);
    if (angle < best) { best = angle; chosen.copy(candidate); }
  }
  return best;
}

/**
 * Turn d away from nearby wood while retaining its tube's length and clearing all other solids.
 * First search the arc toward the bark's outward normal and its four diagonal tangents; if a
 * concave bark fork or an overhanging boulder/root near the soil blocks that cone, search the
 * full tangent ring, world up, and opposite hemisphere so any clear tube from `p` is found.
 * A base from which none clears is refused rather than drawing a tube through the solid.
 */
export function turnFromBark(trees: TreeLayout, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number, clear: TubeClear): void {
  const b = trees.woodNearest(p.x + d.x * len / 2, p.y + d.y * len / 2, p.z + d.z * len / 2, gap + len, null, hit);
  if (!Number.isFinite(b.gap)) throw new RangeError("FEELER_DEEP_IN_WOOD: no nearby face can turn this article clear");
  const out = new THREE.Vector3(b.nx, b.ny, b.nz), across = new THREE.Vector3().crossVectors(out, d);
  if (across.lengthSq() < 1e-12) across.crossVectors(out, Math.abs(out.y) < 0.9 ? UP : RIGHT);
  across.normalize();
  const along = new THREE.Vector3().crossVectors(out, across).normalize();
  const primary = [out, out.clone().add(across).normalize(), out.clone().sub(across).normalize(),
    out.clone().add(along).normalize(), out.clone().sub(along).normalize()];
  const chosen = new THREE.Vector3();
  let best = searchTurn(d, len, clear, primary, chosen);
  if (best === Infinity) {
    const back = out.clone().negate();
    const wide = [
      across, across.clone().negate(), along, along.clone().negate(), UP,
      back.clone().add(across).normalize(), back.clone().sub(across).normalize(),
      back.clone().add(along).normalize(), back.clone().sub(along).normalize(), back,
    ];
    best = searchTurn(d, len, clear, wide, chosen);
  }
  if (best === Infinity) throw new RangeError(`FEELER_BARK_BASE_NOT_CLEAR: no clear tube from (${String(p.x)}, ${String(p.y)}, ${String(p.z)})`);
  d.copy(chosen);
}

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
