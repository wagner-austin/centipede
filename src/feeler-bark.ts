/** Bark contact for flexible feelers, using the same mesh-distance query as the climbing surface. */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import type { TreeLayout } from "./tree-layout.js";

const hit = newBarkHit();
/** One quarter of the rope's 0.004 margin; even the tolerated boundary stays outside its tube. */
const TOLERANCE = 0.001;

/**
 * Whether a whole tube stands outside wood. A midpoint's signed distance bounds every point of its
 * interval below by distance minus half its length (distance to a solid is 1-Lipschitz). Unresolved
 * intervals are bisected to 0.001, and accepted only within that stated clearance tolerance.
 * Distant tubes take one spatially bounded query; there is no height field filling space under roots.
 */
export function barkClear(trees: TreeLayout, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  const interval = (lo: number, hi: number): boolean => {
    const half = (hi - lo) / 2, mid = (hi + lo) / 2;
    const b = trees.woodNearest(p.x + d.x * mid, p.y + d.y * mid, p.z + d.z * mid, gap + half, null, hit);
    if (b.gap === Infinity) return !trees.insideWood(p.x + d.x * mid, p.y + d.y * mid, p.z + d.z * mid, 0);
    if (b.gap >= gap + half) return true;
    if (b.gap < gap - TOLERANCE) return false;
    if (half <= TOLERANCE) return b.gap - half >= gap - TOLERANCE;
    return interval(lo, mid) && interval(mid, hi);
  };
  return interval(0, len);
}

/** Put a point gap outside the wood along its nearest exposed face's normal. */
export function restOnBark(trees: TreeLayout, p: THREE.Vector3, gap: number): boolean {
  const b = trees.woodNearest(p.x, p.y, p.z, Infinity, null, hit);
  if (b.gap === Infinity && trees.insideWood(p.x, p.y, p.z, 0)) throw new RangeError("FEELER_DEEP_IN_WOOD: no nearby face can release this endpoint");
  if (b.gap >= gap) return false;
  p.x += b.nx * (gap - b.gap); p.y += b.ny * (gap - b.gap); p.z += b.nz * (gap - b.gap);
  return true;
}

/** An article-clearance predicate, including the soil, stones and rocks as well as bark. */
export interface TubeClear { (dir: THREE.Vector3): boolean }

/**
 * Turn d away from nearby wood while retaining its tube's length and clearing all other solids.
 * Search the arc toward the bark's outward normal and its four diagonal tangents, then take the
 * least clear turn. These directions are actual geometry normals, including down under an overhang.
 * A base from which none clears is refused rather than drawing a tube through the solid.
 */
export function turnFromBark(trees: TreeLayout, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number, clear: TubeClear): void {
  const b = trees.woodNearest(p.x + d.x * len / 2, p.y + d.y * len / 2, p.z + d.z * len / 2, gap + len, null, hit);
  if (!Number.isFinite(b.gap)) throw new RangeError("FEELER_DEEP_IN_WOOD: no nearby face can turn this article clear");
  const out = new THREE.Vector3(b.nx, b.ny, b.nz), across = new THREE.Vector3().crossVectors(out, d);
  if (across.lengthSq() < 1e-12) across.crossVectors(out, Math.abs(out.y) < 0.9 ? UP : RIGHT);
  across.normalize();
  const along = new THREE.Vector3().crossVectors(out, across).normalize();
  const directions = [out, out.clone().add(across).normalize(), out.clone().sub(across).normalize(),
    out.clone().add(along).normalize(), out.clone().sub(along).normalize()];
  let best = Infinity;
  const chosen = new THREE.Vector3(), candidate = new THREE.Vector3(), rotation = new THREE.Quaternion(), part = new THREE.Quaternion();
  for (const toward of directions) {
    if (!clear(toward)) continue;
    rotation.setFromUnitVectors(d, toward);
    let lo = 0, hi = 1;
    for (let step = 0; step < 16; step++) {
      const mid = (lo + hi) / 2;
      candidate.copy(d).applyQuaternion(part.identity().slerp(rotation, mid));
      if (clear(candidate)) hi = mid; else lo = mid;
    }
    candidate.copy(d).applyQuaternion(part.identity().slerp(rotation, hi));
    const angle = d.angleTo(candidate);
    if (angle < best) { best = angle; chosen.copy(candidate); }
  }
  if (best === Infinity) throw new RangeError(`FEELER_BARK_BASE_NOT_CLEAR: no clear tube from (${String(p.x)}, ${String(p.y)}, ${String(p.z)})`);
  d.copy(chosen);
}

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
