/**
 * The soil's shape: gentle rolls a few body-heights high, smooth enough that feet and body can read
 * it analytically anywhere.
 *
 * The world is WORLD_SIZE across and wraps: walk off one edge and you come in at the other. Every
 * wave here has a whole number of cycles across the world, so the ground at x and at x + WORLD_SIZE
 * is the same and the seam cannot be seen. The ground mesh evaluates the same sum on the GPU
 * (TERRAIN_GLSL); the two are written from the same wavenumbers.
 */
import type * as THREE from "three";

export const WORLD_SIZE = 2000;
export const WORLD_HALF = WORLD_SIZE / 2;

/** A wavenumber with exactly `cycles` periods across the world. */
const k = (cycles: number): number => (2 * Math.PI * cycles) / WORLD_SIZE;
const A = { x: k(73), z: k(60) };            // broad rolls
const B = { x: k(194), z: k(137) };          // a diagonal swell
const C = { x: k(414), z: k(350) };          // fine ripple

/**
 * The soil's steepest slope, a bound on terrainHeight's gradient anywhere: each term is at most its
 * amplitude times its wavevector's length steep (for the broad rolls, sin(a x) cos(b z) changes along
 * a unit u by at most a |u_x| + b |u_z|, so by at most the length of (a, b)). Some 0.1423.
 */
export const TERRAIN_SLOPE = 0.16 * Math.hypot(A.x, A.z) + 0.07 * Math.hypot(B.x, B.z) + 0.025 * Math.hypot(C.x, C.z);
/**
 * The soil's sharpest bend, a bound on terrainHeight's second derivative along any line: each term's
 * is at most its amplitude times its wavevector's length squared (for the broad rolls,
 * (a |u_x| + b |u_z|)^2, at most a^2 + b^2). Some 0.1256.
 */
export const TERRAIN_BEND = 0.16 * (A.x ** 2 + A.z ** 2) + 0.07 * (B.x ** 2 + B.z ** 2) + 0.025 * (C.x ** 2 + C.z ** 2);

/**
 * The soil's height at (x, z).
 *
 * Args:
 *   x (number): world x.
 *   z (number): world z.
 *
 * Returns:
 *   number: the height, within 0.255 of zero.
 */
export function terrainHeight(x: number, z: number): number {
  return 0.16 * Math.sin(A.x * x + 0.6) * Math.cos(A.z * z - 0.3)
    + 0.07 * Math.sin(B.x * x + B.z * z + 1.7)
    + 0.025 * Math.sin(C.x * x - C.z * z);
}

/** Maximum absolute height of terrainHeight anywhere (0.16 + 0.07 + 0.025). */
export const TERRAIN_MAX = 0.255;

/**
 * Certify vertical clearance along a finite segment, including both endpoints. Over each of twelve
 * intervals, the soil can rise above its endpoint chord by at most TERRAIN_BEND times the squared
 * plan length divided by eight. These are interval bounds, not unproved point samples. A vertical
 * or zero-length segment has zero sag, so equality at its base remains clear.
 */
export function terrainClears(p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  const wholeSag = TERRAIN_BEND * (d.x * d.x + d.z * d.z) * len * len / 8;
  if (Math.min(p.y, p.y + d.y * len) >= TERRAIN_MAX + gap + wholeSag + 1e-9) return true;
  const end = p.y + d.y * len - (terrainHeight(p.x + d.x * len, p.z + d.z * len) + gap);
  let before = p.y - (terrainHeight(p.x, p.z) + gap);
  if (Math.min(before, end) >= wholeSag + 1e-9) return true;
  const sag = wholeSag / (12 * 12);
  for (let i = 1; i <= 12; i++) {
    const t = len * i / 12;
    const after = i === 12 ? end : p.y + d.y * t - (terrainHeight(p.x + d.x * t, p.z + d.z * t) + gap);
    if (Math.min(before, after) < sag) return false;
    before = after;
  }
  return true;
}

/**
 * How fast the soil rises at (x, z) going along (dx, dz): terrainHeight's slope there, each term
 * differentiated exactly, dotted with the direction. Per unit of (dx, dz)'s length times that length,
 * so a direction of length 0 rises 0.
 *
 * Args:
 *   x (number): world x.
 *   z (number): world z.
 *   dx (number): the direction's x.
 *   dz (number): the direction's z.
 *
 * Returns:
 *   number: the rise, at most TERRAIN_SLOPE times the direction's length either way.
 */
export function terrainRise(x: number, z: number, dx: number, dz: number): number {
  const a = A.x * x + 0.6, b = A.z * z - 0.3, swell = 0.07 * Math.cos(B.x * x + B.z * z + 1.7), ripple = 0.025 * Math.cos(C.x * x - C.z * z);
  return (0.16 * A.x * Math.cos(a) * Math.cos(b) + B.x * swell + C.x * ripple) * dx
    + (-0.16 * A.z * Math.sin(a) * Math.sin(b) + B.z * swell - C.z * ripple) * dz;
}

/** A number written for GLSL. */
export const glslFloat = (v: number): string => v.toFixed(9);

/** terrainHeight for a vertex shader, with its surface normal by central differences. */
export const TERRAIN_GLSL = `
float terrainHeight(vec2 p) {
  return 0.16 * sin(${glslFloat(A.x)} * p.x + 0.6) * cos(${glslFloat(A.z)} * p.y - 0.3)
    + 0.07 * sin(${glslFloat(B.x)} * p.x + ${glslFloat(B.z)} * p.y + 1.7)
    + 0.025 * sin(${glslFloat(C.x)} * p.x - ${glslFloat(C.z)} * p.y);
}
vec3 terrainNormal(vec2 p) {
  const float e = 0.05;
  float hx = terrainHeight(p + vec2(e, 0.0)) - terrainHeight(p - vec2(e, 0.0));
  float hz = terrainHeight(p + vec2(0.0, e)) - terrainHeight(p - vec2(0.0, e));
  return normalize(vec3(-hx, 2.0 * e, -hz));
}
`;

/**
 * A wavenumber for anything else that varies over the ground (soil shading, the grass's wind), the
 * nearest to `approx` with a whole number of cycles (at least one) across the world.
 *
 * Args:
 *   approx (number): the wavenumber wanted, in radians per metre.
 *
 * Returns:
 *   number: the wavenumber used.
 */
export const wrapK = (approx: number): number => k(Math.max(1, Math.round((approx * WORLD_SIZE) / (2 * Math.PI))));

/** x reduced into [-WORLD_HALF, WORLD_HALF). */
export const wrapCoord = (x: number): number =>
  (x >= -WORLD_HALF && x < WORLD_HALF ? x : x - WORLD_SIZE * Math.floor((x + WORLD_HALF) / WORLD_SIZE));
