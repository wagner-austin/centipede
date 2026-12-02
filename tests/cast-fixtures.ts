/**
 * Fixtures the stone, surface and cast tests share: the plateau stone whose every height is known
 * without running the code, a ray built from its parts, and a comparison of values worked by hand.
 */
import * as THREE from "three";

/** The plateau's half-width and height. */
export const SIDE = 0.2, TOP = 0.15;
/** A square plateau SIDE in half-width at height TOP: two triangles, float32 as a mesh holds them. */
export const plateau = new Float32Array([
  -SIDE, TOP, -SIDE, SIDE, TOP, -SIDE, SIDE, TOP, SIDE,
  -SIDE, TOP, -SIDE, SIDE, TOP, SIDE, -SIDE, TOP, SIDE,
]);
/** The plateau's reach from its middle: its corner, SIDE along both axes. */
export const R = SIDE * Math.SQRT2;

/** The ray from (px, py, pz) along (dx, dy, dz), its direction kept at the length given. */
export const ray = (px: number, py: number, pz: number, dx: number, dy: number, dz: number): THREE.Ray =>
  new THREE.Ray(new THREE.Vector3(px, py, pz), new THREE.Vector3(dx, dy, dz));

/** Whether got and want are as long, and every value of got within tol of want's. */
export const near = (got: readonly number[], want: readonly number[], tol: number): boolean =>
  got.length === want.length && got.every((g, i) => Math.abs(g - (want[i] ?? NaN)) < tol);
