/**
 * The bark shader's hooks (src/bark-shader.ts barkShader): it rewrites three.js's own standard shader at
 * the chunks it names, injects the camera occlusion cut-out, and refuses, by the chunk's name, a shader
 * that lacks one, rather than compile a trunk whose bark fades into no soil.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { barkShader } from "../src/bark-shader.js";
import { newOcclusionUniforms } from "../src/occlusion.js";

const maps = { detail: new THREE.Texture(), detailNormal: new THREE.Texture(), soil: new THREE.Texture() };
const occlusion = newOcclusionUniforms();
const standard = (): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } =>
  ({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });

test("rewrites three.js's standard shader, binding bark maps and camera occlusion cut-out uniforms without fog override", () => {
  const shader = standard();
  barkShader(shader, maps, occlusion);
  for (const chunk of ["#include <common>", "#include <begin_vertex>"]) expect(shader.vertexShader).toContain(chunk);
  for (const chunk of ["#include <common>", "#include <map_fragment>", "#include <normal_fragment_maps>", "#include <clipping_planes_fragment>"]) {
    expect(shader.fragmentShader).toContain(chunk);
  }
  expect(shader.vertexShader).toContain("vSoilRise = barkWorld.y - terrainHeight( barkWorld.xz );");
  expect(shader.fragmentShader).toContain("uCutoutCam");
  expect([shader.uniforms["barkDetail"]?.value, shader.uniforms["barkDetailNormal"]?.value, shader.uniforms["barkSoil"]?.value]).toStrictEqual([maps.detail, maps.detailNormal, maps.soil]);
  expect([shader.uniforms["uCutoutCam"], shader.uniforms["uCutoutTarget"], shader.uniforms["uCutoutRadius"]])
    .toStrictEqual([occlusion.uCutoutCam, occlusion.uCutoutTarget, occlusion.uCutoutRadius]);
});

test.each([
  ["vertexShader", "#include <begin_vertex>"], ["vertexShader", "#include <common>"],
  ["fragmentShader", "#include <map_fragment>"], ["fragmentShader", "#include <normal_fragment_maps>"],
] as const)("refuses a %s without %s, by its name", (part, chunk) => {
  const shader = standard();
  shader[part] = shader[part].replace(chunk, "");
  expect(() => { barkShader(shader, maps, occlusion); }).toThrow(`BARK_SHADER_UNHOOKED: the bark shader has no ${chunk}`);
});
