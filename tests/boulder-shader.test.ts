/**
 * Triplanar boulder shader hooks and seamless rock normal map generation (src/boulder-shader.ts,
 * src/boulders.ts, board task 8d4f518b).
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { boulderShader } from "../src/boulder-shader.js";
import { ROCK_NORMAL_SIZE, rockNormalData } from "../src/boulders.js";
import { held } from "../src/util.js";

const maps = { color: new THREE.Texture(), normal: new THREE.Texture() };
const standard = (): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } =>
  ({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });

test("rewrites three.js standard shader for triplanar colour and whiteout normal blending", () => {
  const shader = standard();
  boulderShader(shader, maps);
  for (const chunk of ["#include <common>", "#include <begin_vertex>"]) expect(shader.vertexShader).toContain(chunk);
  for (const chunk of ["#include <common>", "#include <map_fragment>", "#include <normal_fragment_maps>"]) {
    expect(shader.fragmentShader).toContain(chunk);
  }
  expect(shader.fragmentShader).toContain("boulderWeights()");
  expect([shader.uniforms["boulderColor"]?.value, shader.uniforms["boulderNormalMap"]?.value]).toStrictEqual([maps.color, maps.normal]);
  // Phone cost budget: 3 conditional colour taps + 3 conditional normal taps = at most 6 texture fetches.
  const taps = shader.fragmentShader.match(/texture2D\s*\(\s*boulder(?:Color|NormalMap)\b/gu) ?? [];
  expect(taps.length).toBe(6);
});

test.each([
  ["vertexShader", "#include <common>"],
  ["vertexShader", "#include <begin_vertex>"],
  ["fragmentShader", "#include <common>"],
  ["fragmentShader", "#include <map_fragment>"],
  ["fragmentShader", "#include <normal_fragment_maps>"],
] as const)("refuses a %s without %s, by its name", (part, chunk) => {
  const shader = standard();
  shader[part] = shader[part].replace(chunk, "");
  expect(() => { boulderShader(shader, maps); }).toThrow(`BOULDER_SHADER_UNHOOKED: the boulder shader has no ${chunk}`);
});

test("rockNormalData bakes a cached, seamless, unit-length tangent-space normal map with real stone relief", () => {
  const first = rockNormalData();
  const second = rockNormalData();
  expect(second).toBe(first);
  expect(first.length).toBe(ROCK_NORMAL_SIZE * ROCK_NORMAL_SIZE * 4);

  let maxTilt = 0;
  let edgeJumpSum = 0;
  for (let y = 0; y < ROCK_NORMAL_SIZE; y++) {
    for (let x = 0; x < ROCK_NORMAL_SIZE; x++) {
      const idx = (y * ROCK_NORMAL_SIZE + x) * 4;
      const nx = (held(first[idx], idx, first.length) / 255) * 2 - 1;
      const ny = (held(first[idx + 1], idx + 1, first.length) / 255) * 2 - 1;
      const nz = (held(first[idx + 2], idx + 2, first.length) / 255) * 2 - 1;
      const a = held(first[idx + 3], idx + 3, first.length);
      expect(a).toBe(255);
      expect(nz).toBeGreaterThan(0.5);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 1);
      const tilt = Math.hypot(nx, ny);
      if (tilt > maxTilt) maxTilt = tilt;
    }
    const left = (y * ROCK_NORMAL_SIZE) * 4;
    const right = (y * ROCK_NORMAL_SIZE + (ROCK_NORMAL_SIZE - 1)) * 4;
    edgeJumpSum += Math.abs(held(first[left], left, first.length) - held(first[right], right, first.length));
  }
  expect(maxTilt).toBeGreaterThan(0.15);
  expect(edgeJumpSum / ROCK_NORMAL_SIZE).toBeLessThan(20);
});
