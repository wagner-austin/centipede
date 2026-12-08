/**
 * The orbit camera remains strictly gravity-relative (src/camera.ts OrbitCam; board task eea0ced1):
 * elevation and azimuth never flip or swing when the centipede hangs upside down or moves round
 * branches; only player drag/wheel changes them. When the player tilts below the horizon near the
 * soil, the following camera stays clamped above the terrain floor.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { OrbitCam } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { terrainHeight } from "../../src/terrain.js";
import { openTrees } from "../tree-fixtures.js";

/** A camera looking at `target` from 10 out at az 0.7, el above the level, over `bark`. */
function rig(
  target: THREE.Vector3,
  el: number,
  bark: { barkClearance(p: THREE.Vector3): number },
): { camera: THREE.PerspectiveCamera; cam: OrbitCam; node: HTMLDivElement } {
  const node = document.createElement("div"), camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, node, () => undefined, bark);
  cam.setView(0.7, el, 10);
  cam.target.copy(target);
  return { camera, cam, node };
}

/** The arm at elevation e and az 0.7: (cos e sin az, sin e, cos e cos az). */
const armAt = (e: number): THREE.Vector3 => new THREE.Vector3(Math.cos(e) * Math.sin(0.7), Math.sin(e), Math.cos(e) * Math.cos(0.7));

test("holds the player's gravity-relative elevation and azimuth unchanged at any height or branch surround", () => {
  const target = new THREE.Vector3(3, 50, -2), { camera, cam } = rig(target, 0.28, new Ground(openTrees()));
  cam.follow = false;
  cam.update(1 / 60, target);
  expect(cam.elevation()).toBe(0.28);
  expect(camera.position.distanceTo(target.clone().addScaledVector(armAt(0.28), 10))).toBeLessThan(1e-9);
  const view = camera.getWorldDirection(new THREE.Vector3());
  expect(view.distanceTo(cam.arm(new THREE.Vector3()).negate())).toBeLessThan(1e-9);
  expect(cam.screenUp(new THREE.Vector3()).dot(view)).toBeCloseTo(0, 12);
  expect(cam.screenUp(new THREE.Vector3()).y).toBeCloseTo(Math.cos(0.28), 12);
  cam.dispose();
});

test("at negative elevation just over the soil, the following camera is held above the ground", () => {
  const y = terrainHeight(0, 0) + 0.5, target = new THREE.Vector3(0, y, 0), { camera, cam } = rig(target, -0.28, new Ground(openTrees()));
  cam.update(1 / 60, target);
  const at = camera.position;
  expect(at.y).toBeCloseTo(terrainHeight(at.x, at.z) + 0.4, 9);
  cam.dispose();
});

test("with intervening bark along the arm, elevation, azimuth, and full distance stay strictly calm", () => {
  const target = new THREE.Vector3(0, 50, 0);
  // Intervening branch near y = 49..50.5 does not touch the camera eye at y ≈ 52.8
  const { camera, cam } = rig(target, 0.28, { barkClearance: (p: THREE.Vector3): number => (p.y < 50.5 && p.y > 49.0 ? 0 : 10) });
  for (let k = 0; k < 40; k++) {
    cam.update(0.1, target);
    expect(cam.az).toBe(0.7);
    expect(cam.elevation()).toBe(0.28);
    expect(camera.position.distanceTo(target)).toBeCloseTo(10, 9);
  }
  cam.dispose();
});
