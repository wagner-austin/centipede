/**
 * The bark's shader: three.js's standard material, its scan maps as they are, with three things added
 * (docs/plans/trees.md, revision 4):
 *
 * - Close-up bark. The scan's one texture is stretched over a trunk scaled about 4x, about a unit a
 *   texel against a centipede some 30 units long. A tiling bark photograph is laid over it at its own
 *   size, DETAIL_TILE (its 1 m patch drawn as 1 m), projected along the three axes and blended by the
 *   surface's facing (triplanar), so it has no seams. Its luminance, over its own mean, scales the
 *   scan's colour, so the scan keeps its hue and the photograph adds its grain; its normals are blended
 *   over the scan's by the whiteout blend (Ben Golus, "Normal Mapping for a Triplanar Shader", 2017).
 *   Mipmaps average both away at a distance, the luminance ratio to 1 and the normals to the surface's.
 * - Bark into soil. Within SOIL_CREEP of the soil the bark takes the soil's own colour (soil.ts), the
 *   edge broken by the photograph's luminance, so a trunk stands in the dirt, not on it.
 * - Its own haze. The scene's haze hides the edge of the ground drawn round the centipede and would
 *   leave a trunk a few lengths off a pale wall; bark is hazed at BARK_FOG_DENSITY, so a tree is
 *   BARK_LOST hidden at LOAD_MARGIN, where it is built, and comes out of the haze.
 */
import * as THREE from "three";
import { SOIL_SHADE_GLSL, SOIL_TILE, SOIL_TINT_GLSL } from "./soil.js";
import { TERRAIN_GLSL, glslFloat } from "./terrain.js";
import { LOAD_MARGIN } from "./tree-field.js";
import { METRE } from "./tree-shape.js";

/** How much of a tree the haze hides at LOAD_MARGIN, where it is built. */
export const BARK_LOST = 0.98;
/** The bark's exponential-squared haze density: 1 - exp(-(density x LOAD_MARGIN)^2) = BARK_LOST. */
export const BARK_FOG_DENSITY = Math.sqrt(-Math.log(1 - BARK_LOST)) / LOAD_MARGIN;
/** The close-up bark's repeat: its photographed 1 m patch at its own size, in units. */
export const DETAIL_TILE = METRE;
/** The close-up bark's mean linear luminance (Rec. 709 weights), measured over its 2048 x 2048 colour map. */
export const DETAIL_MEAN = 0.10872;
/** How far up the bark, in units above the soil, soil colour reaches where the photograph is at its mean. */
export const SOIL_CREEP = 4;
/** A projection plane whose share of the close-up bark is under this is not read: under 2% of the mix. */
export const PLANE_MIN = 0.02;

/** The maps the bark's shader adds. */
export interface BarkMaps {
  readonly detail: THREE.Texture;
  readonly detailNormal: THREE.Texture;
  readonly soil: THREE.Texture;
}

/** A shader as three.js hands it to onBeforeCompile. */
interface Shader { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }

const HOOKS = ["#include <common>", "#include <begin_vertex>"] as const;
const FRAGMENT_HOOKS = ["#include <common>", "#include <map_fragment>", "#include <normal_fragment_maps>", "#include <fog_fragment>"] as const;

const VARYINGS = "varying vec3 vBarkPos;\nvarying vec3 vBarkNormal;\nvarying vec2 vSoilXZ;\nvarying float vSoilRise;";

const tile = glslFloat(DETAIL_TILE);

/** Replace one hook, refusing a shader that lacks it. */
function hook(source: string, at: string, by: string): string {
  if (!source.includes(at)) throw new Error(`BARK_SHADER_UNHOOKED: the bark shader has no ${at}`);
  return source.replace(at, by);
}

/**
 * Turn a standard material's shader into the bark's, in place.
 *
 * Args:
 *   shader (Shader): what onBeforeCompile is given.
 *   maps (BarkMaps): the close-up bark's colour and normals, and the soil's texture.
 *
 * Raises:
 *   Error: BARK_SHADER_UNHOOKED when the shader lacks a chunk the bark replaces.
 */
export function barkShader(shader: Shader, maps: BarkMaps): void {
  shader.uniforms["barkDetail"] = { value: maps.detail };
  shader.uniforms["barkDetailNormal"] = { value: maps.detailNormal };
  shader.uniforms["barkSoil"] = { value: maps.soil };
  let v = shader.vertexShader;
  v = hook(v, HOOKS[0], `${HOOKS[0]}\n${TERRAIN_GLSL}\n${VARYINGS}`);
  v = hook(v, HOOKS[1], [
    HOOKS[1],
    "vec4 barkWorld = modelMatrix * vec4( transformed, 1.0 );",
    "vBarkPos = transformed;",
    "vBarkNormal = normalize( mat3( modelMatrix ) * objectNormal );",
    "vSoilXZ = barkWorld.xz;",
    "vSoilRise = barkWorld.y - terrainHeight( barkWorld.xz );",
  ].join("\n"));
  shader.vertexShader = v;
  let f = shader.fragmentShader;
  f = hook(f, FRAGMENT_HOOKS[0], [
    FRAGMENT_HOOKS[0], SOIL_SHADE_GLSL, VARYINGS,
    "uniform sampler2D barkDetail;\nuniform sampler2D barkDetailNormal;\nuniform sampler2D barkSoil;",
    // each projection's share by the surface's facing; a share under PLANE_MIN is dropped and the rest
    // renormalised, so an upright trunk reads two planes, not three
    `vec3 barkWeights() { vec3 w = pow( abs( normalize( vBarkNormal ) ), vec3( 4.0 ) ); w /= w.x + w.y + w.z; w *= step( vec3( ${glslFloat(PLANE_MIN)} ), w ); return w / ( w.x + w.y + w.z ); }`,
  ].join("\n"));
  f = hook(f, FRAGMENT_HOOKS[1], [
    FRAGMENT_HOOKS[1],
    "vec3 bw = barkWeights();",
    `vec2 bX = vBarkPos.zy / ${tile}, bY = vBarkPos.xz / ${tile}, bZ = vBarkPos.xy / ${tile};`,
    "vec3 barkGrain = vec3( 0.0 );",
    "if ( bw.x > 0.0 ) barkGrain += texture2D( barkDetail, bX ).rgb * bw.x;",
    "if ( bw.y > 0.0 ) barkGrain += texture2D( barkDetail, bY ).rgb * bw.y;",
    "if ( bw.z > 0.0 ) barkGrain += texture2D( barkDetail, bZ ).rgb * bw.z;",
    `float barkLum = dot( barkGrain, vec3( 0.2126, 0.7152, 0.0722 ) ) / ${glslFloat(DETAIL_MEAN)};`,
    "diffuseColor.rgb *= barkLum;",
    // the soil's own colour where the bark meets it, its edge raised where the grain is bright; above
    // the creep the mix is 0, so the soil is read only below it
    `float barkCreep = ${glslFloat(SOIL_CREEP)} * ( 0.5 + 0.5 * barkLum );`,
    "if ( vSoilRise < barkCreep ) {",
    `  vec3 barkSoilColour = texture2D( barkSoil, vSoilXZ / ${glslFloat(SOIL_TILE)} ).rgb * soilShade( vSoilXZ ) * ${SOIL_TINT_GLSL};`,
    "  diffuseColor.rgb = mix( diffuseColor.rgb, barkSoilColour, 1.0 - smoothstep( 0.0, barkCreep, vSoilRise ) );",
    "}",
  ].join("\n"));
  f = hook(f, FRAGMENT_HOOKS[2], [
    FRAGMENT_HOOKS[2],
    "vec3 bN = normalize( vBarkNormal ), barkNormal = vec3( 0.0 );",
    "if ( bw.x > 0.0 ) { vec3 n = texture2D( barkDetailNormal, bX ).xyz * 2.0 - 1.0; barkNormal += vec3( n.xy + bN.zy, abs( n.z ) * bN.x ).zyx * bw.x; }",
    "if ( bw.y > 0.0 ) { vec3 n = texture2D( barkDetailNormal, bY ).xyz * 2.0 - 1.0; barkNormal += vec3( n.xy + bN.xz, abs( n.z ) * bN.y ).xzy * bw.y; }",
    "if ( bw.z > 0.0 ) { vec3 n = texture2D( barkDetailNormal, bZ ).xyz * 2.0 - 1.0; barkNormal += vec3( n.xy + bN.xy, abs( n.z ) * bN.z ) * bw.z; }",
    "barkNormal = normalize( barkNormal );",
    // the grain's tilt from the surface, in view space, added to the scan's mapped normal
    "normal = normalize( normal + mat3( viewMatrix ) * ( barkNormal - bN ) );",
  ].join("\n"));
  f = hook(f, FRAGMENT_HOOKS[3], THREE.ShaderChunk.fog_fragment.replaceAll("fogDensity", glslFloat(BARK_FOG_DENSITY)));
  shader.fragmentShader = f;
}
