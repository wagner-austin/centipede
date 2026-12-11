/**
 * Triplanar boulder shading (board task 8d4f518b): projects both granite colour and a precomputed
 * tangent-space relief normal map along the three object axes using Ben Golus's whiteout blend
 * ("Normal Mapping for a Triplanar Shader", 2017), matching bark-shader.ts.
 *
 * Replaces the oblique planar UV map (u = 7(x + 0.5y), v = 7(z + 0.5y)) whose null direction
 * (-0.5, 1, -0.5) stretched texture and bump detail along steep vertical faces. Keeping the relief
 * in a precomputed tangent-space normal map bounds worst-case corner cost to 6 texture fetches
 * (3 colour + 3 normal, vs 12 for three-axis height-bump derivatives), while the PLANE_MIN cutoff
 * drops negligible axes so axis-aligned faces sample 1 plane (2 fetches).
 */
import * as THREE from "three";
import { glslFloat } from "./terrain.js";

/** World-unit repeat of the boulder colour tile, matching the prior horizontal grain scale. */
export const BOULDER_COLOR_TILE = 9.5;
/** World-unit repeat of the boulder relief normal tile for crisp close-up granite pitting. */
export const BOULDER_NORMAL_TILE = 4.75;
/** Projection planes below 2% share are skipped and the remaining weights renormalised. */
export const BOULDER_PLANE_MIN = 0.02;

/** The colour and linear tangent-space normal maps sampled by boulderShader. */
export interface BoulderMaps {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
}

/** A shader as three.js hands it to onBeforeCompile. */
interface Shader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, THREE.IUniform>;
}

const VERTEX_HOOKS = ["#include <common>", "#include <begin_vertex>"] as const;
const FRAGMENT_HOOKS = ["#include <common>", "#include <map_fragment>", "#include <normal_fragment_maps>"] as const;
const VARYINGS = "varying vec3 vBoulderPos;\nvarying vec3 vBoulderNormal;";

const colorTile = glslFloat(BOULDER_COLOR_TILE);
const normalTile = glslFloat(BOULDER_NORMAL_TILE);
const planeMin = glslFloat(BOULDER_PLANE_MIN);

/** Replace one hook chunk, refusing a shader that lacks it. */
function hook(source: string, at: string, by: string): string {
  if (!source.includes(at)) throw new Error(`BOULDER_SHADER_UNHOOKED: the boulder shader has no ${at}`);
  return source.replace(at, by);
}

/**
 * Turn a standard material's shader into a triplanar boulder shader in place.
 *
 * Args:
 *   shader (Shader): what onBeforeCompile is given.
 *   maps (BoulderMaps): seamless boulder colour and tangent-space normal textures.
 *
 * Raises:
 *   Error: BOULDER_SHADER_UNHOOKED when the shader lacks a chunk the boulder shader replaces.
 */
export function boulderShader(shader: Shader, maps: BoulderMaps): void {
  shader.uniforms["boulderColor"] = { value: maps.color };
  shader.uniforms["boulderNormalMap"] = { value: maps.normal };
  let v = shader.vertexShader;
  v = hook(v, VERTEX_HOOKS[0], `${VERTEX_HOOKS[0]}\n${VARYINGS}`);
  v = hook(v, VERTEX_HOOKS[1], `${VERTEX_HOOKS[1]}
vBoulderPos = transformed;
vBoulderNormal = normalize( mat3( modelMatrix ) * objectNormal );`);
  shader.vertexShader = v;
  let f = shader.fragmentShader;
  f = hook(f, FRAGMENT_HOOKS[0], `${FRAGMENT_HOOKS[0]}
${VARYINGS}
uniform sampler2D boulderColor;
uniform sampler2D boulderNormalMap;
vec3 boulderWeights() { vec3 w = pow( abs( normalize( vBoulderNormal ) ), vec3( 4.0 ) ); w /= w.x + w.y + w.z; w *= step( vec3( ${planeMin} ), w ); return w / ( w.x + w.y + w.z ); }`);
  f = hook(f, FRAGMENT_HOOKS[1], `${FRAGMENT_HOOKS[1]}
vec3 bw = boulderWeights();
vec2 bcX = vBoulderPos.zy / ${colorTile}, bcY = vBoulderPos.xz / ${colorTile}, bcZ = vBoulderPos.xy / ${colorTile} + vec2( 0.5 );
vec3 boulderAlbedo = vec3( 0.0 );
if ( bw.x > 0.0 ) boulderAlbedo += texture2D( boulderColor, bcX ).rgb * bw.x;
if ( bw.y > 0.0 ) boulderAlbedo += texture2D( boulderColor, bcY ).rgb * bw.y;
if ( bw.z > 0.0 ) boulderAlbedo += texture2D( boulderColor, bcZ ).rgb * bw.z;
diffuseColor.rgb *= boulderAlbedo;`);
  f = hook(f, FRAGMENT_HOOKS[2], `${FRAGMENT_HOOKS[2]}
vec3 bN = normalize( vBoulderNormal ), boulderNorm = vec3( 0.0 );
vec2 bnX = vBoulderPos.zy / ${normalTile}, bnY = vBoulderPos.xz / ${normalTile}, bnZ = vBoulderPos.xy / ${normalTile} + vec2( 0.5 );
if ( bw.x > 0.0 ) { vec3 n = texture2D( boulderNormalMap, bnX ).xyz * 2.0 - 1.0; boulderNorm += vec3( n.xy + bN.zy, abs( n.z ) * bN.x ).zyx * bw.x; }
if ( bw.y > 0.0 ) { vec3 n = texture2D( boulderNormalMap, bnY ).xyz * 2.0 - 1.0; boulderNorm += vec3( n.xy + bN.xz, abs( n.z ) * bN.y ).xzy * bw.y; }
if ( bw.z > 0.0 ) { vec3 n = texture2D( boulderNormalMap, bnZ ).xyz * 2.0 - 1.0; boulderNorm += vec3( n.xy + bN.xy, abs( n.z ) * bN.z ) * bw.z; }
normal = normalize( mat3( viewMatrix ) * normalize( boulderNorm ) );`);
  shader.fragmentShader = f;
}
