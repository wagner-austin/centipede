/**
 * The plan's clearance (docs/plans/body-antennae.md, "Clearance"), written from the plan for the
 * tests to hold src/feelers.ts to: the article from p along unit d for len stands gap clear where it
 * is at least gap above or beside every rock along its whole length (rockClears, worked by hand in
 * tests/rock-clears.test.ts) and continuously above the field's stone grid and analytic soil.
 * Claims7c40334f/c47a212c/d8578113 replace the former point-only ground premise; the search,
 * equality, outcome and physical assertions remain independent of this shared certificate.
 */
import type * as THREE from "three";
import { rockClears, type Obstacle } from "../../src/rocks.js";
import type { StoneField } from "../../src/stones.js";

/** Samples retained for the independent flat-rock fixture's constant-height premise. */
export const SAMPLES = 12;

/** Whether the article from p along d for len stands gap clear of the ground and the rocks, as the plan says. */
export function clears(ground: StoneField, rocks: readonly Obstacle[], p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  if (!rocks.every(r => rockClears(r, p, d, len, gap, gap))) return false;
  return ground.clears(p, d, len, gap);
}
