/**
 * The bark shader's hooks (src/bark-shader.ts barkShader): it rewrites three.js's own standard shader at
 * the chunks it names, and refuses, by the chunk's name, a shader that lacks one, rather than compile a
 * trunk whose bark fades into no soil. The standard shader is three.js's ShaderLib, the source the game's
 * MeshStandardMaterial compiles.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { LOAD_MARGIN } from "../src/tree-field.js";
import { BARK_FOG_DENSITY, barkShader } from "../src/bark-shader.js";

test("hazes bark so a tree is 98% hidden at LOAD_MARGIN, where it is built (docs/plans/trees.md, the bark haze row)", () => {
  // three.js's exponential-squared fog: the share hidden at distance d is 1 - exp(-(density d)^2)
  expect(LOAD_MARGIN).toBe(280);
  expect(1 - Math.exp(-((BARK_FOG_DENSITY * LOAD_MARGIN) ** 2))).toBeCloseTo(0.98, 12);
  // the plan's density, rounded: sqrt(ln 50) / 280 = 1.97788 / 280
  expect(BARK_FOG_DENSITY).toBeCloseTo(0.0070639, 7);
});

const maps = { detail: new THREE.Texture(), detailNormal: new THREE.Texture(), soil: new THREE.Texture() };
const standard = (): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } =>
  ({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });

test("rewrites three.js's standard shader, keeping each chunk it adds to, writing the fog out in its place, and binding the bark's three maps", () => {
  const shader = standard();
  barkShader(shader, maps);
  for (const chunk of ["#include <common>", "#include <begin_vertex>"]) expect(shader.vertexShader).toContain(chunk);
  for (const chunk of ["#include <common>", "#include <map_fragment>", "#include <normal_fragment_maps>"]) expect(shader.fragmentShader).toContain(chunk);
  // the fog chunk is written out, three.js's own fog_fragment, so the bark can take its own density
  expect(shader.fragmentShader).not.toContain("#include <fog_fragment>");
  expect(shader.fragmentShader).toContain("#ifdef USE_FOG");
  expect(shader.vertexShader).toContain("vSoilRise = barkWorld.y - terrainHeight( barkWorld.xz );");
  expect([shader.uniforms["barkDetail"]?.value, shader.uniforms["barkDetailNormal"]?.value, shader.uniforms["barkSoil"]?.value]).toStrictEqual([maps.detail, maps.detailNormal, maps.soil]);
});

test.each([
  ["vertexShader", "#include <begin_vertex>"], ["vertexShader", "#include <common>"],
  ["fragmentShader", "#include <map_fragment>"], ["fragmentShader", "#include <fog_fragment>"],
] as const)("refuses a %s without %s, by its name", (part, chunk) => {
  const shader = standard();
  shader[part] = shader[part].replace(chunk, "");
  expect(() => { barkShader(shader, maps); }).toThrow(`BARK_SHADER_UNHOOKED: the bark shader has no ${chunk}`);
});
