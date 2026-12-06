/**
 * A walking leg's long articles as the house centipede carries them: a tapered shaft set with spines,
 * a few along its length and a crown of them at its far end, where the next article hinges. One
 * geometry per article, instanced over every leg (model.ts), so the spines cost no draw call.
 */
import * as THREE from "three";
import { boneGeometry, mergePlaced, type Placed } from "./util.js";

/** A spine on an article: where along it (0 at its base, 1 at its tip) and where round it (radians). */
export interface Spine {
  readonly along: number;
  readonly round: number;
}

/**
 * How far a spine stands out from the shaft's surface, in shaft radii, how far it leans toward the
 * article's tip, in article lengths, and its base's half-width round the shaft and along it.
 */
export const SPINE = { out: 1.5, lean: 0.035, halfRound: 0.2, halfAlong: 0.005 } as const;

/** The spines of a femur or a tibia: two along its length, either side, and three round its far end. */
export const LEG_SPINES: readonly Spine[] = [
  { along: 0.42, round: 0.6 }, { along: 0.68, round: 3.5 },
  { along: 0.93, round: 0 }, { along: 0.93, round: 2.1 }, { along: 0.93, round: 4.2 },
];

/**
 * One spine: a three-sided spike from a small triangle on the shaft's surface to a point out from it
 * and toward the article's tip. It is built in the article's own unit frame, which each leg then
 * stretches by its length along y and its thickness across, so its proportions are given in those.
 *
 * Args:
 *   r (number): the shaft's radius where the spine stands.
 *   spine (Spine): where it stands.
 *
 * Returns:
 *   THREE.BufferGeometry: three triangles, their uvs all the shaft's at that height, so the spine
 *     takes the colour of the band it stands on.
 */
export function spineGeometry(r: number, spine: Spine): THREE.BufferGeometry {
  const { along, round } = spine;
  const a = [r, along - SPINE.halfAlong, -SPINE.halfRound * r] as const;
  const b = [r, along - SPINE.halfAlong, SPINE.halfRound * r] as const;
  const c = [r, along + SPINE.halfAlong, 0] as const;
  const tip = [r * (1 + SPINE.out), along + SPINE.lean, 0] as const;
  // each side wound so it faces out of the spike, away from the base corner it does not touch
  const pos = new Float32Array([...a, ...tip, ...b, ...b, ...tip, ...c, ...c, ...tip, ...a]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from({ length: 18 }, (_, k) => (k % 2 === 0 ? 0.5 : along)), 2));
  g.computeVertexNormals();
  g.rotateY(round);
  return g;
}

/**
 * A unit-length tapered shaft along +y (boneGeometry) set with spines.
 *
 * Args:
 *   r0 (number): the base radius.
 *   r1 (number): the tip radius.
 *   radial (number): segments round the shaft.
 *   spines (readonly Spine[]): the spines it carries.
 *
 * Returns:
 *   THREE.BufferGeometry: the shaft and its spines as one geometry.
 */
export function spinedBone(r0: number, r1: number, radial: number, spines: readonly Spine[]): THREE.BufferGeometry {
  const still = new THREE.Matrix4();
  const parts: Placed[] = [{ geo: boneGeometry(r0, r1, radial), matrix: still }];
  for (const s of spines) parts.push({ geo: spineGeometry(r0 + (r1 - r0) * s.along, s), matrix: still });
  return mergePlaced(parts);
}
