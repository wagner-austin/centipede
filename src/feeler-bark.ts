/** Bark contact for flexible feelers, using the same mesh-distance query as the climbing surface. */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import type { TreeLayout } from "./tree-layout.js";

const hit = newBarkHit();
/** One quarter of the rope's 0.004 margin; even the tolerated boundary stays outside its tube. */
const TOLERANCE = 0.001;
const _cand = new THREE.Vector3(), _rot = new THREE.Quaternion(), _part = new THREE.Quaternion();
const _out = new THREE.Vector3(), _across = new THREE.Vector3(), _along = new THREE.Vector3();
const _back = new THREE.Vector3(), _chosen = new THREE.Vector3();
const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3(), _p4 = new THREE.Vector3();
const _primary: readonly THREE.Vector3[] = [_p0, _p1, _p2, _p3, _p4];
const _w0 = new THREE.Vector3(), _w1 = new THREE.Vector3(), _w2 = new THREE.Vector3(), _w3 = new THREE.Vector3(), _w4 = new THREE.Vector3();
const _w5 = new THREE.Vector3(), _w6 = new THREE.Vector3(), _w7 = new THREE.Vector3(), _w8 = new THREE.Vector3(), _w9 = new THREE.Vector3();
const _wide: readonly THREE.Vector3[] = [_w0, _w1, _w2, _w3, _w4, _w5, _w6, _w7, _w8, _w9];

/**
 * Whether a whole tube of radius `gap` around [p, p + len * d] stands outside wood, read directly
 * from the trees' triangle hashes (TreeLayout.woodSegmentClear). When `baseOutside` is true, `p`
 * is already known outside wood so the midpoint inside-wood check is skipped once triangles clear.
 */
export function barkClear(trees: TreeLayout, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number, baseOutside = false): boolean {
  return trees.woodSegmentClear(p.x, p.y, p.z, p.x + d.x * len, p.y + d.y * len, p.z + d.z * len, gap, baseOutside);
}

/**
 * Put a point gap outside the wood along its nearest exposed face's normal, relaxing up to 6 passes
 * so a socket or joint in a concave branch crotch clears every adjacent bark face.
 */
export function restOnBark(trees: TreeLayout, p: THREE.Vector3, gap: number): boolean {
  let moved = false;
  for (let pass = 0; pass < 6; pass++) {
    if (trees.nearWood(p.x, p.z).length === 0 || trees.woodClearWithin(p.x, p.y, p.z, gap) || !trees.mayHoldWood(p.x, p.y, p.z, gap)) break;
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
  const tipStop = TOLERANCE / 4;
  for (const toward of directions) {
    const span = d.angleTo(toward);
    let lo = 0, hi = best < span ? best / span : 1;
    _rot.setFromUnitVectors(d, toward);
    _cand.copy(d).applyQuaternion(_part.identity().slerp(_rot, hi));
    if (!clear(_cand)) continue;
    while ((hi - lo) * span * len > tipStop) {
      const mid = (lo + hi) / 2;
      _cand.copy(d).applyQuaternion(_part.identity().slerp(_rot, mid));
      if (clear(_cand)) hi = mid; else lo = mid;
    }
    _cand.copy(d).applyQuaternion(_part.identity().slerp(_rot, hi));
    const angle = d.angleTo(_cand);
    if (angle < best) { best = angle; chosen.copy(_cand); }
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
  _out.set(b.nx, b.ny, b.nz);
  _across.crossVectors(_out, d);
  if (_across.lengthSq() < 1e-12) _across.crossVectors(_out, Math.abs(_out.y) < 0.9 ? UP : RIGHT);
  _across.normalize();
  _along.crossVectors(_out, _across).normalize();
  _p0.copy(_out);
  _p1.copy(_out).add(_across).normalize();
  _p2.copy(_out).sub(_across).normalize();
  _p3.copy(_out).add(_along).normalize();
  _p4.copy(_out).sub(_along).normalize();
  let best = searchTurn(d, len, clear, _primary, _chosen);
  if (best === Infinity) {
    _back.copy(_out).negate();
    _w0.copy(_across); _w1.copy(_across).negate(); _w2.copy(_along); _w3.copy(_along).negate(); _w4.copy(UP);
    _w5.copy(_back).add(_across).normalize(); _w6.copy(_back).sub(_across).normalize();
    _w7.copy(_back).add(_along).normalize(); _w8.copy(_back).sub(_along).normalize(); _w9.copy(_back);
    best = searchTurn(d, len, clear, _wide, _chosen);
  }
  if (best === Infinity) throw new RangeError(`FEELER_BARK_BASE_NOT_CLEAR: no clear tube from (${String(p.x)}, ${String(p.y)}, ${String(p.z)})`);
  d.copy(_chosen);
}

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
