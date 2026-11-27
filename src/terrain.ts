/**
 * The soil's shape: gentle rolls a few body-heights high, smooth enough that feet and body can read
 * it analytically anywhere.
 *
 * The world is WORLD_SIZE across and wraps: walk off one edge and you come in at the other. Every
 * wave here has a whole number of cycles across the world, so the ground at x and at x + WORLD_SIZE
 * is the same and the seam cannot be seen. The ground mesh evaluates the same sum on the GPU
 * (TERRAIN_GLSL); the two are written from the same wavenumbers.
 */
export const WORLD_SIZE = 2000;
export const WORLD_HALF = WORLD_SIZE / 2;

/** A wavenumber with exactly `cycles` periods across the world. */
const k = (cycles: number): number => (2 * Math.PI * cycles) / WORLD_SIZE;
const A = { x: k(73), z: k(60) };            // broad rolls
const B = { x: k(194), z: k(137) };          // a diagonal swell
const C = { x: k(414), z: k(350) };          // fine ripple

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
export const wrapCoord = (x: number): number => x - WORLD_SIZE * Math.floor((x + WORLD_HALF) / WORLD_SIZE);
