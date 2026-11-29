/** Blade silhouettes on the real GPU distinguish a flexible stem from a rigid root hinge. */
import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { grassMaterial, type Grass } from "../../src/flora.js";
import { held } from "../../src/util.js";

const disposables: { dispose(): void }[] = [];
afterEach(() => {
  for (const resource of disposables) resource.dispose();
  disposables.length = 0;
});

interface BladeView {
  readonly grass: Grass;
  draw(): void;
  band(bottom: number, top: number): number;
}

function blade(origin: number): BladeView {
  const grass = grassMaterial();
  const renderer = new THREE.WebGLRenderer();
  const target = new THREE.WebGLRenderTarget(512, 512);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-0.6, 0.6, 0.6, -0.6, 0.1, 10);
  camera.position.set(origin, 0.5, 3);
  camera.lookAt(origin, 0.5, 0);
  const mesh = new THREE.InstancedMesh(grass.geometry, grass.material, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0.08, 1, 1));
  mesh.position.x = origin;
  scene.add(mesh);
  disposables.push(mesh, grass.geometry, grass.material, target, renderer);
  renderer.setRenderTarget(target);
  const pixels = new Uint8Array(512 * 512 * 4);
  return {
    grass,
    draw(): void {
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, 512, 512, pixels);
    },
    band(bottom: number, top: number): number {
      let sum = 0, count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        // Orthographic camera covers x=-0.6..0.6 and y=-0.1..1.1 metres.
        const y = (Math.floor(i / 4 / 512) + 0.5) / 512 * 1.2 - 0.1;
        if (y >= bottom && y <= top && held(pixels[i], i, pixels.length) > 20) {
          sum += ((i / 4) % 512 + 0.5) / 512 * 1.2 - 0.6;
          count++;
        }
      }
      expect(count).toBeGreaterThan(10);
      return sum / count;
    },
  };
}

test.each([0, 17, -31].flatMap(origin => [-1, 1].map(side => ({ origin, side }))))("contact at x=$origin side=$side curves the blade above its anchored base", ({ origin, side }) => {
  const view = blade(origin);
  view.grass.pressed(0);
  view.draw();
  const lowerRest = view.band(0.15, 0.25), upperRest = view.band(0.6, 0.7);
  const rootRest = view.band(0, 0.015);
  held(view.grass.pressers[0], 0, view.grass.pressers.length).set(origin - side * 0.5, 0, 0, 0.6);
  view.grass.pressed(1);
  view.draw();
  // A rigid rotation gives equal horizontal displacement per unit height.
  // Flexible grass must visibly bend more above the base (at least 25%).
  const lowerSlope = side * (view.band(0.15, 0.25) - lowerRest) / 0.2;
  const upperSlope = side * (view.band(0.6, 0.7) - upperRest) / 0.65;
  expect(upperSlope).toBeGreaterThan(0.08);
  expect(lowerSlope).toBeLessThan(upperSlope * 0.75);
  expect(Math.abs(view.band(0, 0.015) - rootRest)).toBeLessThan(0.004);
});

test("a pressed blade retains gentle wind motion without moving its root", () => {
  const view = blade(0);
  held(view.grass.pressers[0], 0, view.grass.pressers.length).set(-0.15, 0, 0, 0.6);
  view.grass.pressed(1);
  view.grass.sway(0);
  view.draw();
  const tip = view.band(0.35, 0.45), root = view.band(0, 0.015);
  view.grass.sway(Math.PI / 3.2);
  view.draw();
  // At least 2mm of movement is visible at this scale; roots stay within 1 pixel.
  expect(view.band(0.35, 0.45) - tip).toBeGreaterThan(0.002);
  expect(Math.abs(view.band(0, 0.015) - root)).toBeLessThan(1.2 / 512);
});
