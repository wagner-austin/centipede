/**
 * The tiny gravel's distance detail: each stone is drawn at its full size within GRAVEL_NEAR of the
 * camera and shrinks smoothly into the soil by GRAVEL_FAR, where a stone covers under a pixel and
 * drew only a speckle; a chunk with no stone inside GRAVEL_FAR submits none. At the camera's default
 * distance (17 units, 13.4 across the ground) the stones round the centipede are drawn at 85% of their
 * size (1 - smoothstep(10, 24, 13.4)).
 */
import * as THREE from "three";

/** Within this many units of the camera, across the ground, a stone is drawn whole. */
export const GRAVEL_NEAR = 10;
/** By this many units a stone has shrunk to nothing. */
export const GRAVEL_FAR = 24;

/**
 * Whether any point of a square chunk lies within GRAVEL_FAR of a point, across the ground.
 *
 * Args:
 *   x (number): the point's x.
 *   z (number): the point's z.
 *   ox (number): the chunk's least x.
 *   oz (number): the chunk's least z.
 *   span (number): the chunk's side.
 *
 * Returns:
 *   boolean: true when the nearest point of the square is nearer than GRAVEL_FAR.
 */
export function gravelInRange(x: number, z: number, ox: number, oz: number, span: number): boolean {
  const dx = Math.max(ox - x, 0, x - ox - span), dz = Math.max(oz - z, 0, z - oz - span);
  return dx * dx + dz * dz < GRAVEL_FAR * GRAVEL_FAR;
}

/**
 * The gravel's shared material: opaque, each stone scaled about its own centre by its distance from
 * the camera (fadeGravel), so it fades with no blending and no second pass. Its roughness is the
 * published grit's.
 *
 * Returns:
 *   THREE.MeshStandardMaterial: the material.
 */
export function gravelMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  material.onBeforeCompile = fadeGravel;
  return material;
}

/**
 * Scale each instance about its own centre by its distance from the camera across the ground: whole
 * within GRAVEL_NEAR, nothing by GRAVEL_FAR, smoothly between. The distances reach the shader as
 * uniforms, as they are.
 *
 * Args:
 *   shader ({ uniforms, vertexShader }): the program three.js is about to compile, edited in place.
 *
 * Raises:
 *   Error: GRAVEL_SHADER when the vertex shader has no begin_vertex chunk to scale.
 */
export function fadeGravel(shader: { uniforms: { [name: string]: THREE.IUniform }; vertexShader: string }): void {
  const chunk = "#include <begin_vertex>";
  if (!shader.vertexShader.includes(chunk)) throw new Error("GRAVEL_SHADER: the vertex shader has no begin_vertex chunk to scale");
  shader.uniforms.gravelNear = { value: GRAVEL_NEAR };
  shader.uniforms.gravelFar = { value: GRAVEL_FAR };
  shader.vertexShader = `uniform float gravelNear;\nuniform float gravelFar;\n${shader.vertexShader.replace(chunk, [
    chunk,
    // the instance's centre across the ground: its world matrix's translation, x and z
    "vec2 gravelCentre = ( modelMatrix * instanceMatrix )[ 3 ].xz;",
    "transformed *= 1.0 - smoothstep( gravelNear, gravelFar, distance( cameraPosition.xz, gravelCentre ) );",
  ].join("\n"))}`;
}

/**
 * Submit a chunk's gravel only when some of it can be drawn: before each render the mesh's count is
 * its full count when the chunk lies within GRAVEL_FAR of the camera, and 0 otherwise. It reads the
 * mesh's live world position, so a chunk moved across the world's wrap needs nothing more.
 *
 * Args:
 *   mesh (THREE.InstancedMesh): one chunk's gravel, its origin at the chunk's least corner.
 *   span (number): the chunk's side.
 */
export function limitGravel(mesh: THREE.InstancedMesh, span: number): void {
  const count = mesh.count, origin = new THREE.Vector3(), eye = new THREE.Vector3();
  mesh.onBeforeRender = (_renderer, _scene, camera): void => {
    origin.setFromMatrixPosition(mesh.matrixWorld);
    camera.getWorldPosition(eye);
    mesh.count = gravelInRange(eye.x, eye.z, origin.x, origin.z, span) ? count : 0;
  };
}
