/**
 * The orbit camera under a limb (src/camera.ts OrbitCam; board tasks 389b1076 and 5e85ed20):
 * where the body hangs upside down, the elevation mirrors cleanly to the underside (-el) via
 * elevationShare while staying calm without auto-dipping or whipping around intervening branches
 * (intervening wood is opened by the occlusion cut-out shader). Near the soil, the swung camera is
 * held above the floor.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { OrbitCam, UNDER_FULL, UNDER_START, elevationShare } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { terrainHeight } from "../../src/terrain.js";
import { openTrees } from "../tree-fixtures.js";

const DOWN = new THREE.Vector3(0, -1, 0);

/** A camera looking at `target` from 10 out at az 0.7, 0.28 above the level, over `bark`. */
function rig(target: THREE.Vector3, bark: { barkClearance(p: THREE.Vector3): number }): { camera: THREE.PerspectiveCamera; cam: OrbitCam; node: HTMLDivElement } {
  const node = document.createElement("div"), camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, node, () => undefined, bark);
  cam.setView(0.7, 0.28, 10);
  cam.target.copy(target);
  return { camera, cam, node };
}

/** The arm at elevation e and az 0.7, as camera.ts states it: (cos e sin az, sin e, cos e cos az). */
const armAt = (e: number): THREE.Vector3 => new THREE.Vector3(Math.cos(e) * Math.sin(0.7), Math.sin(e), Math.cos(e) * Math.cos(0.7));

test("the arm keeps its elevation down to a way out of -0.2, mirrors it from -0.7, and steps smoothly between", () => {
  expect([UNDER_START, UNDER_FULL]).toStrictEqual([-0.2, -0.7]);
  for (const [y, share] of [[1, 1], [0, 1], [-0.2, 1], [-0.325, 0.6875], [-0.45, 0], [-0.575, -0.6875], [-0.7, -1], [-1, -1]] as const) {
    expect(elevationShare(y)).toBeCloseTo(share, 12);
  }
});

test("under a limb with open air round it, the camera stands as far below the body as it was chosen above", () => {
  const target = new THREE.Vector3(3, 50, -2), { camera, cam } = rig(target, new Ground(openTrees()));
  cam.follow = false;
  cam.update(1 / 60, target, DOWN);
  expect(cam.elevation()).toBe(-0.28);
  expect(camera.position.distanceTo(target.clone().addScaledVector(armAt(-0.28), 10))).toBeLessThan(1e-9);
  const view = camera.getWorldDirection(new THREE.Vector3());
  expect(view.distanceTo(cam.arm(new THREE.Vector3()).negate())).toBeLessThan(1e-9);
  expect(cam.screenUp(new THREE.Vector3()).dot(view)).toBeCloseTo(0, 12);
  expect(cam.screenUp(new THREE.Vector3()).y).toBeCloseTo(Math.cos(0.28), 12);
  // halfway through the swing, on a surface whose way out is 0.45 down, it is level with the body
  cam.update(1 / 60, target, new THREE.Vector3(0, -0.45, Math.sqrt(1 - 0.45 * 0.45)));
  expect(cam.elevation()).toBeCloseTo(0, 12);
  expect(camera.position.y).toBeCloseTo(50, 9);
  // and on the floor it is where it always was
  cam.update(1 / 60, target, new THREE.Vector3(0, 1, 0));
  expect(cam.elevation()).toBe(0.28);
  expect(camera.position.distanceTo(target.clone().addScaledVector(armAt(0.28), 10))).toBeLessThan(1e-9);
  cam.dispose();
});

test("swung below a body hanging just over the soil, the following camera is held above the ground", () => {
  const y = terrainHeight(0, 0) + 0.5, target = new THREE.Vector3(0, y, 0), { camera, cam } = rig(target, new Ground(openTrees()));
  cam.update(1 / 60, target, DOWN);
  const at = camera.position;
  expect(at.y).toBeCloseTo(terrainHeight(at.x, at.z) + 0.4, 9);
  cam.dispose();
});

test("under a limb with intervening bark along the arm, elevation and azimuth stay calm at -el while open eye stays at full distance", () => {
  const target = new THREE.Vector3(0, 50, 0);
  // Intervening branch near y = 49.5..50 does not sit on the camera eye at y ≈ 47.2
  const { camera, cam } = rig(target, { barkClearance: (p: THREE.Vector3): number => (p.y > 49.0 ? 0 : 10) });
  for (let k = 0; k < 40; k++) {
    cam.update(0.1, target, DOWN);
    expect(cam.az).toBe(0.7);
    expect(cam.elevation()).toBeCloseTo(-0.28, 12);
    expect(camera.position.distanceTo(target)).toBeCloseTo(10, 9);
  }
  cam.dispose();
});
