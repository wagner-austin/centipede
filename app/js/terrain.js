// The soil's shape: gentle rolls a few body-heights high, smooth enough that feet and body can read
// it analytically anywhere.
//
// The world is WORLD_SIZE across and wraps: walk off one edge and you come in at the other. Every
// wave here has a whole number of cycles across the world, so the ground at x and at x + WORLD_SIZE
// is the same and the seam cannot be seen. The ground mesh evaluates the same sum on the GPU
// (TERRAIN_GLSL); the two must stay identical.
export const WORLD_SIZE = 2000;
export const WORLD_HALF = WORLD_SIZE / 2;

// a wavenumber with exactly `cycles` periods across the world
const k = cycles => (2 * Math.PI * cycles) / WORLD_SIZE;
const A = { x: k(73), z: k(60) };            // broad rolls
const B = { x: k(194), z: k(137) };          // a diagonal swell
const C = { x: k(414), z: k(350) };          // fine ripple

export function terrainHeight(x, z) {
  return 0.16 * Math.sin(A.x * x + 0.6) * Math.cos(A.z * z - 0.3)
    + 0.07 * Math.sin(B.x * x + B.z * z + 1.7)
    + 0.025 * Math.sin(C.x * x - C.z * z);
}

// The same function for a vertex shader, with its surface normal by central differences.
const f = v => v.toFixed(9);
export const TERRAIN_GLSL = `
float terrainHeight(vec2 p) {
  return 0.16 * sin(${f(A.x)} * p.x + 0.6) * cos(${f(A.z)} * p.y - 0.3)
    + 0.07 * sin(${f(B.x)} * p.x + ${f(B.z)} * p.y + 1.7)
    + 0.025 * sin(${f(C.x)} * p.x - ${f(C.z)} * p.y);
}
vec3 terrainNormal(vec2 p) {
  const float e = 0.05;
  float hx = terrainHeight(p + vec2(e, 0.0)) - terrainHeight(p - vec2(e, 0.0));
  float hz = terrainHeight(p + vec2(0.0, e)) - terrainHeight(p - vec2(0.0, e));
  return normalize(vec3(-hx, 2.0 * e, -hz));
}
`;

// A wavenumber for anything else that varies over the ground (soil shading, the grass's wind), kept
// to whole cycles across the world for the same reason.
export const wrapK = approx => k(Math.max(1, Math.round((approx * WORLD_SIZE) / (2 * Math.PI))));

// x reduced into [-WORLD_HALF, WORLD_HALF)
export const wrapCoord = x => x - WORLD_SIZE * Math.floor((x + WORLD_HALF) / WORLD_SIZE);
