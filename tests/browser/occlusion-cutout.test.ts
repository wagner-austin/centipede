/**
 * Real-WebGL verification of the Bayer-dithered camera occlusion cut-out shader (src/occlusion.ts,
 * board task 5e85ed20):
 * - an intervening bark/boulder wall between camera and target is dither-cut open at center to
 *   reveal the target behind it, while remaining solid outside CUTOUT_RADIUS and behind the target;
 * - on a real Game, World.place updates world.occlusion uniforms to match camera.position and
 *   cam.target every rendered frame, scene.fog is null, and no canopy leaf meshes are built.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { boulderMaterials } from "../../src/boulders.js";
import {
  CUTOUT_RADIUS,
  newOcclusionUniforms,
  occlusionShader,
  updateOcclusionUniforms,
} from "../../src/occlusion.js";
import { makeGame } from "./page.js";

describe("camera occlusion cut-out in Chromium WebGL (5e85ed20)", () => {
  test("dithers intervening occluders open to reveal a hidden target while leaving outer and rear geometry solid", () => {
    const side = 64;
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas"), preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(side, side, false);
    const shaderErrors: string[] = [];
    renderer.debug.onShaderError = (gl, program, vertex, fragment): void => {
      shaderErrors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join("\n"));
    };

    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 3));
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 20);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const occlusion = newOcclusionUniforms(CUTOUT_RADIUS);
    updateOcclusionUniforms(occlusion, camera.position, new THREE.Vector3(0, 0, 0));

    // Bright red target box at the origin (representing the centipede)
    const targetMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    const targetMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.5), targetMat);
    scene.add(targetMesh);

    // Intervening blue wall at z = 8 using occlusionShader (representing a trunk/boulder between camera and bug)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2040ff, roughness: 1, metalness: 0 });
    wallMat.onBeforeCompile = (shader): void => { occlusionShader(shader, occlusion); };
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), wallMat);
    wall.position.set(0, 0, 8);
    scene.add(wall);

    // Rear green wall behind the target at z = -2 using occlusionShader (must stay 100% solid)
    const rearMat = new THREE.MeshStandardMaterial({ color: 0x20dd40, roughness: 1, metalness: 0 });
    rearMat.onBeforeCompile = (shader): void => { occlusionShader(shader, occlusion); };
    const rear = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), rearMat);
    rear.position.set(0, 0, -2);
    scene.add(rear);

    const readPixel = (x: number, y: number): readonly [number, number, number] => {
      const px = new Uint8Array(4);
      renderer.getContext().readPixels(x, y, 1, 1, WebGLRenderingContext.RGBA, WebGLRenderingContext.UNSIGNED_BYTE, px);
      return [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];
    };

    // With cutout disabled (radius = 0), center pixel is blocked by the blue wall
    occlusion.uCutoutRadius.value = 0;
    renderer.render(scene, camera);
    const [br, , bb] = readPixel(side / 2, side / 2);
    expect(bb).toBeGreaterThan(br + 40);

    // With cutout enabled (CUTOUT_RADIUS), center pixel reveals the red target cleanly
    occlusion.uCutoutRadius.value = CUTOUT_RADIUS;
    renderer.render(scene, camera);
    const [cr, cg, cb] = readPixel(side / 2, side / 2);
    expect(cr).toBeGreaterThan(200);
    expect(cr).toBeGreaterThan(cb + 100);
    expect(cg).toBeLessThan(80);

    // Corner pixel far outside CUTOUT_RADIUS stays solid blue wall
    const [er, , eb] = readPixel(2, 2);
    expect(eb).toBeGreaterThan(er + 40);

    // Removing the target shows the rear wall behind z = 0 stayed solid green (not cut open)
    targetMesh.visible = false;
    renderer.render(scene, camera);
    const [gr, gg, gb] = readPixel(side / 2, side / 2);
    expect(gg).toBeGreaterThan(gr + 40);
    expect(gg).toBeGreaterThan(gb + 40);

    // Also compile real boulderMaterials with occlusionShader to verify zero WebGL errors
    const bump = new THREE.Texture();
    const bMats = boulderMaterials(1, bump, occlusion);
    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [...bMats.values()][0]);
    scene.add(bMesh);
    renderer.render(scene, camera);
    expect(shaderErrors).toStrictEqual([]);

    for (const m of bMats.values()) m.dispose();
    bump.dispose();
    targetMat.dispose();
    wallMat.dispose();
    rearMat.dispose();
    renderer.dispose();
  });

  test("real Game updates world.occlusion uniforms on render, clears scene.fog, and builds no leaf meshes", () => {
    const g = makeGame();
    g.render(1 / 60);
    expect(g.scene.fog).toBeNull();
    expect(g.world.occlusion.uCutoutRadius.value).toBe(CUTOUT_RADIUS);
    expect(g.world.occlusion.uCutoutCam.value.distanceTo(g.camera.position)).toBeLessThan(1e-9);
    expect(g.world.occlusion.uCutoutTarget.value.distanceTo(g.cam.target)).toBeLessThan(1e-9);
    let leafMeshes = 0;
    g.scene.traverse(obj => { if (obj.userData["component"] === "leaves") leafMeshes++; });
    expect(leafMeshes).toBe(0);
  });
});
