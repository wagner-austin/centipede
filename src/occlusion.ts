/**
 * Camera-to-centipede occlusion cut-out shader (board task 5e85ed20): smoothly dithers open a
 * screen-space 4x4 Bayer window through intervening tree bark and boulders strictly between the
 * camera eye and the centipede so the centipede stays visible without yanking or whipping the
 * camera around branches.
 */
import * as THREE from "three";
import { glslFloat } from "./terrain.js";
import { smoothstep } from "./util.js";

/** World-space radius of the occlusion cut-out cylinder at the centipede (covers body + leg span). */
export const CUTOUT_RADIUS = 3.2;
/** Taper factor of the cut-out radius near the camera eye relative to CUTOUT_RADIUS at the centipede. */
export const CUTOUT_NEAR_SCALE = 0.45;
/** Inner radial share that dithers fully open before feathering smoothly out to CUTOUT_RADIUS. */
export const CUTOUT_SOFT_INNER = 0.45;
/** Distance short of the centipede centre where the cut-out stops so footing bark stays solid. */
export const CUTOUT_STOP_SHORT = 0.45;
/** Fractional axial transition width approaching CUTOUT_STOP_SHORT. */
export const CUTOUT_STOP_FADE = 0.12;

/** Shared per-world uniforms driving the camera-to-centipede occlusion cut-out on bark and boulders. */
export interface OcclusionUniforms {
  readonly uCutoutCam: { value: THREE.Vector3 };
  readonly uCutoutTarget: { value: THREE.Vector3 };
  readonly uCutoutRadius: { value: number };
}

/** A shader as three.js hands it to onBeforeCompile. */
export interface OcclusionShaderTarget {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, THREE.IUniform>;
}

/** Create fresh occlusion cut-out uniforms for a world. */
export function newOcclusionUniforms(radius: number = CUTOUT_RADIUS): OcclusionUniforms {
  return {
    uCutoutCam: { value: new THREE.Vector3() },
    uCutoutTarget: { value: new THREE.Vector3() },
    uCutoutRadius: { value: radius },
  };
}

/** Update the shared occlusion uniforms in place for the current rendered camera and target. */
export function updateOcclusionUniforms(uniforms: OcclusionUniforms, cam: THREE.Vector3, target: THREE.Vector3): void {
  uniforms.uCutoutCam.value.copy(cam);
  uniforms.uCutoutTarget.value.copy(target);
}

/**
 * Branchless 4x4 ordered Bayer threshold in [0, 15/16], matching the GLSL fragment cut-out exactly.
 */
export function bayer4x4(px: number, py: number): number {
  const bx = ((Math.floor(px) % 4) + 4) % 4;
  const by = ((Math.floor(py) % 4) + 4) % 4;
  const b1x = Math.floor(bx * 0.5);
  const b1y = Math.floor(by * 0.5);
  const b0x = bx - b1x * 2;
  const b0y = by - b1y * 2;
  return ((b0x * 2 + Math.abs(b0x - b0y)) * 4 + (b1x * 2 + Math.abs(b1x - b1y))) / 16;
}

/**
 * Evaluate the occlusion opacity factor in [0, 1] for a world-space surface point (1 = fully solid,
 * 0 = fully cut open), matching the fragment shader formula verbatim.
 */
export function occlusionFade(world: THREE.Vector3, cam: THREE.Vector3, target: THREE.Vector3, radius: number = CUTOUT_RADIUS): number {
  const sx = target.x - cam.x, sy = target.y - cam.y, sz = target.z - cam.z;
  const len2 = sx * sx + sy * sy + sz * sz;
  if (len2 <= 1e-4 || radius <= 0) return 1;
  const rx = world.x - cam.x, ry = world.y - cam.y, rz = world.z - cam.z;
  const t = (rx * sx + ry * sy + rz * sz) / len2;
  const dist = Math.sqrt(len2);
  const maxT = Math.max(0, (dist - CUTOUT_STOP_SHORT) / dist);
  if (t <= 0 || t >= maxT) return 1;
  const dx = rx - sx * t, dy = ry - sy * t, dz = rz - sz * t;
  const perp = Math.hypot(dx, dy, dz);
  const rad = radius * (CUTOUT_NEAR_SCALE + (1 - CUTOUT_NEAR_SCALE) * t);
  if (perp >= rad) return 1;
  const radialFade = smoothstep(rad * CUTOUT_SOFT_INNER, rad, perp);
  const axialFade = smoothstep(maxT - CUTOUT_STOP_FADE, maxT, t);
  return Math.max(radialFade, axialFade);
}

const VERT_HOOKS = ["#include <common>", "#include <begin_vertex>"] as const;
const FRAG_HOOKS = ["#include <common>", "#include <clipping_planes_fragment>"] as const;

function hook(source: string, at: string, by: string): string {
  if (!source.includes(at)) throw new Error(`OCCLUSION_SHADER_UNHOOKED: the occlusion shader has no ${at}`);
  return source.replace(at, by);
}

/**
 * Inject the Bayer-dithered camera-to-centipede occlusion cut-out into a standard material shader.
 *
 * Args:
 *   shader (OcclusionShaderTarget): shader passed to material.onBeforeCompile.
 *   uniforms (OcclusionUniforms): shared per-world camera/target/radius uniforms.
 *
 * Raises:
 *   Error: OCCLUSION_SHADER_UNHOOKED when the shader lacks an expected Three.js include chunk.
 */
export function occlusionShader(shader: OcclusionShaderTarget, uniforms: OcclusionUniforms): void {
  shader.uniforms["uCutoutCam"] = uniforms.uCutoutCam;
  shader.uniforms["uCutoutTarget"] = uniforms.uCutoutTarget;
  shader.uniforms["uCutoutRadius"] = uniforms.uCutoutRadius;
  let v = shader.vertexShader;
  v = hook(v, VERT_HOOKS[0], `${VERT_HOOKS[0]}\nvarying vec3 vCutoutWorld;`);
  v = hook(v, VERT_HOOKS[1], `${VERT_HOOKS[1]}\nvCutoutWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
  shader.vertexShader = v;

  let f = shader.fragmentShader;
  f = hook(f, FRAG_HOOKS[0], `${FRAG_HOOKS[0]}
varying vec3 vCutoutWorld;
uniform vec3 uCutoutCam;
uniform vec3 uCutoutTarget;
uniform float uCutoutRadius;`);
  f = hook(f, FRAG_HOOKS[1], `${FRAG_HOOKS[1]}
{
  vec3 cutSeg = uCutoutTarget - uCutoutCam;
  float cutLen2 = dot( cutSeg, cutSeg );
  if ( cutLen2 > 1e-4 && uCutoutRadius > 0.0 ) {
    vec3 cutRel = vCutoutWorld - uCutoutCam;
    float cutT = dot( cutRel, cutSeg ) / cutLen2;
    float cutDist = sqrt( cutLen2 );
    float cutMaxT = max( 0.0, ( cutDist - ${glslFloat(CUTOUT_STOP_SHORT)} ) / cutDist );
    if ( cutT > 0.0 && cutT < cutMaxT ) {
      float cutPerp = length( cutRel - cutSeg * cutT );
      float cutRad = uCutoutRadius * mix( ${glslFloat(CUTOUT_NEAR_SCALE)}, 1.0, cutT );
      if ( cutPerp < cutRad ) {
        float cutFade = max(
          smoothstep( cutRad * ${glslFloat(CUTOUT_SOFT_INNER)}, cutRad, cutPerp ),
          smoothstep( cutMaxT - ${glslFloat(CUTOUT_STOP_FADE)}, cutMaxT, cutT )
        );
        vec2 bp = floor( mod( gl_FragCoord.xy, 4.0 ) );
        vec2 b1 = floor( bp * 0.5 );
        vec2 b0 = bp - b1 * 2.0;
        float bayer = ( ( b0.x * 2.0 + abs( b0.x - b0.y ) ) * 4.0 + ( b1.x * 2.0 + abs( b1.x - b1.y ) ) ) / 16.0;
        if ( cutFade <= bayer ) discard;
      }
    }
  }
}`);
  shader.fragmentShader = f;
}
