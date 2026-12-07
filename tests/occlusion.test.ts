/**
 * Unit tests for camera-to-centipede occlusion cut-out math and shader injection
 * (src/occlusion.ts, board task 5e85ed20).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import {
  CUTOUT_NEAR_SCALE,
  CUTOUT_RADIUS,
  CUTOUT_SOFT_INNER,
  CUTOUT_STOP_SHORT,
  bayer4x4,
  newOcclusionUniforms,
  occlusionFade,
  occlusionShader,
  updateOcclusionUniforms,
} from "../src/occlusion.js";

describe("camera occlusion cut-out math and shader", () => {
  test("bayer4x4 produces all 16 distinct ordered thresholds in [0, 15/16] and wraps negative coords", () => {
    const seen = new Set<number>();
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const v = bayer4x4(x, y);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
        seen.add(v);
        expect(bayer4x4(x - 4, y - 8)).toBe(v);
      }
    }
    expect(seen.size).toBe(16);
  });

  test("occlusionFade cuts only geometry strictly between camera and target within tapered radius", () => {
    const cam = new THREE.Vector3(0, 0, 20);
    const target = new THREE.Vector3(0, 0, 0);
    // Degenerate zero-length ray or zero radius leaves geometry solid
    expect(occlusionFade(new THREE.Vector3(0, 0, 10), target, target)).toBe(1);
    expect(occlusionFade(new THREE.Vector3(0, 0, 10), cam, target, 0)).toBe(1);
    // Behind camera (t <= 0) or behind/at target footing (t >= maxT) stays 100% solid
    expect(occlusionFade(new THREE.Vector3(0, 0, 25), cam, target)).toBe(1);
    expect(occlusionFade(new THREE.Vector3(0, 0, 0), cam, target)).toBe(1);
    expect(occlusionFade(new THREE.Vector3(0, 0, -5), cam, target)).toBe(1);
    expect(occlusionFade(new THREE.Vector3(0, 0, CUTOUT_STOP_SHORT * 0.5), cam, target)).toBe(1);
    // Mid-way on the sightline centerline is completely cut open (0)
    expect(occlusionFade(new THREE.Vector3(0, 0, 10), cam, target)).toBe(0);
    // Outside tapered radius at t = 0.5 stays solid
    const midRad = CUTOUT_RADIUS * (CUTOUT_NEAR_SCALE + (1 - CUTOUT_NEAR_SCALE) * 0.5);
    expect(occlusionFade(new THREE.Vector3(midRad + 0.1, 0, 10), cam, target)).toBe(1);
    // In the radial feather band between soft inner and outer radius, fade is strictly in (0, 1)
    const feather = occlusionFade(new THREE.Vector3(midRad * (0.5 + CUTOUT_SOFT_INNER * 0.5), 0, 10), cam, target);
    expect(feather).toBeGreaterThan(0);
    expect(feather).toBeLessThan(1);
    // Approaching CUTOUT_STOP_SHORT fades smoothly back toward solid so footing stays crisp
    const nearFoot = occlusionFade(new THREE.Vector3(0, 0, CUTOUT_STOP_SHORT + 0.5), cam, target);
    expect(nearFoot).toBeGreaterThan(0);
    expect(nearFoot).toBeLessThan(1);
  });

  test("occlusionShader injects uniforms and GLSL hooks and refuses missing chunks by name", () => {
    const uniforms = newOcclusionUniforms();
    const cam = new THREE.Vector3(1, 2, 3), target = new THREE.Vector3(4, 5, 6);
    updateOcclusionUniforms(uniforms, cam, target);
    expect(uniforms.uCutoutCam.value.toArray()).toStrictEqual([1, 2, 3]);
    expect(uniforms.uCutoutTarget.value.toArray()).toStrictEqual([4, 5, 6]);
    expect(uniforms.uCutoutRadius.value).toBe(CUTOUT_RADIUS);

    const standard = (): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> } =>
      ({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });

    const shader = standard();
    occlusionShader(shader, uniforms);
    expect(shader.vertexShader).toContain("vCutoutWorld");
    expect(shader.fragmentShader).toContain("uCutoutCam");
    expect(shader.fragmentShader).toContain("discard;");
    expect([shader.uniforms["uCutoutCam"], shader.uniforms["uCutoutTarget"], shader.uniforms["uCutoutRadius"]])
      .toStrictEqual([uniforms.uCutoutCam, uniforms.uCutoutTarget, uniforms.uCutoutRadius]);

    for (const [part, chunk] of [
      ["vertexShader", "#include <common>"],
      ["vertexShader", "#include <begin_vertex>"],
      ["fragmentShader", "#include <common>"],
      ["fragmentShader", "#include <clipping_planes_fragment>"],
    ] as const) {
      const broken = standard();
      broken[part] = broken[part].replace(chunk, "");
      expect(() => { occlusionShader(broken, uniforms); }).toThrow(`OCCLUSION_SHADER_UNHOOKED: the occlusion shader has no ${chunk}`);
    }
  });
});
