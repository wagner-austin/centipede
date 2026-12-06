/**
 * The orbit camera under a limb (src/camera.ts OrbitCam; board task 389b1076, A2): where the body hangs
 * upside down, the elevation the player chose above it would put the camera in the limb's wood, so the
 * arm swings to the other side of the level, and sinks further toward straight below while the limb
 * itself still blocks it. Every expected value is worked by hand from the stated constants: the swing
 * is a smooth step from all of the chosen elevation at a way out of world y -0.2 to its mirror at
 * -0.7; the sink eases at 2 a second toward 1.45 below the level, holds while the body hangs there,
 * pauses while the player drags, and eases back out once the body is no longer under a limb.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { ORBIT_CLEAR_RATE, OrbitCam, UNDER_FULL, UNDER_START, elevationShare } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { terrainHeight } from "../../src/terrain.js";
import { openTrees } from "../tree-fixtures.js";

const DOWN = new THREE.Vector3(0, -1, 0);
/** The lowest the arm stands (camera.ts MAX_EL, below the level). */
const LOWEST = 1.45;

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
  // t = (y + 0.2) / -0.5, the share 1 - 2 t^2 (3 - 2 t): at -0.325 t is 1/4, 1 - 2 * 0.15625; at -0.575, 3/4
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
  // it looks back up along its arm, the horizon level, and its screen-up square to both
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
  // 10 sin 0.28 = 2.76 below the body would be 2.26 under the soil: it stands 0.4 over it instead
  const at = camera.position;
  expect(at.y).toBeCloseTo(terrainHeight(at.x, at.z) + 0.4, 9);
  cam.dispose();
});

test("where the limb blocks the swung arm it sinks toward straight below at ORBIT_CLEAR_RATE, holds there, and eases back out off the limb", () => {
  const target = new THREE.Vector3(0, 50, 0);
  // a limb whose wood is everything higher than half a unit under the body
  const { camera, cam } = rig(target, { barkClearance: (p: THREE.Vector3): number => (p.y > 49.5 ? 0 : 10) });
  expect(ORBIT_CLEAR_RATE).toBe(2);
  // the arm's first probe, 1 out at 0.28 below the level, is sin 0.28 = 0.276 under the body, in the wood:
  // each blocked frame of 0.1 s closes 1 - exp(-0.2) of what is left of the 1.45 - 0.28 = 1.17 to the lowest
  cam.update(0.1, target, DOWN);
  expect(cam.elevation()).toBeCloseTo(-(0.28 + 1.17 * (1 - Math.exp(-0.2))), 12);
  // at 0.492 below, sin 0.492 = 0.473 is still in the wood; after the second frame, at 0.666, sin is 0.618 and the arm is clear
  cam.update(0.1, target, DOWN);
  const sunk = -(0.28 + 1.17 * (1 - Math.exp(-0.4)));
  expect(cam.elevation()).toBeCloseTo(sunk, 12);
  expect(Math.sin(-sunk)).toBeGreaterThan(0.5);
  // clear, it sinks no further and stays there while the body hangs, its arm easing out to its whole length in open air
  for (let k = 0; k < 60; k++) {
    cam.update(0.1, target, DOWN);
    expect(cam.elevation()).toBeCloseTo(sunk, 12);
    expect(camera.position.y).toBeLessThanOrEqual(49.5);
  }
  expect(camera.position.distanceTo(target)).toBeGreaterThan(9.99);
  expect(camera.position.distanceTo(target.clone().addScaledVector(armAt(sunk), camera.position.distanceTo(target)))).toBeLessThan(1e-9);
  // round the limb's side and onto its top: the swing returns and the sink eases out, back to the chosen elevation
  for (let k = 0; k < 30; k++) cam.update(0.1, target, new THREE.Vector3(1, 0, 0));
  for (let k = 0; k < 80; k++) cam.update(0.1, target, new THREE.Vector3(0, 1, 0));
  expect(cam.elevation()).toBeCloseTo(0.28, 6);
  cam.dispose();
});

test("wood all round the body sinks the arm to the lowest it stands and never past it", () => {
  const target = new THREE.Vector3(0, 50, 0);
  const { cam } = rig(target, { barkClearance: (p: THREE.Vector3): number => (p.distanceTo(target) < 3 ? 0 : 10) });
  let last = -0.28;
  for (let k = 0; k < 200; k++) {
    cam.update(0.1, target, DOWN);
    expect(cam.elevation()).toBeLessThanOrEqual(last);
    expect(cam.elevation()).toBeGreaterThanOrEqual(-LOWEST);
    last = cam.elevation();
  }
  expect(last).toBeCloseTo(-LOWEST, 9);
  cam.dispose();
});

test("the sink pauses while the player drags the view, and a camera that stops following drops it at once", () => {
  const target = new THREE.Vector3(0, 50, 0);
  const { cam, node } = rig(target, { barkClearance: (p: THREE.Vector3): number => (p.y > 49.5 ? 0 : 10) });
  node.setPointerCapture = (): void => undefined;
  node.releasePointerCapture = (): void => undefined;
  node.hasPointerCapture = (): boolean => true;
  node.dispatchEvent(new PointerEvent("pointerdown", { button: 0, pointerId: 1, clientX: 100, clientY: 100 }));
  cam.update(0.1, target, DOWN);
  expect(cam.elevation()).toBe(-0.28);
  node.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
  cam.update(0.1, target, DOWN);
  expect(cam.elevation()).toBeCloseTo(-(0.28 + 1.17 * (1 - Math.exp(-0.2))), 12);
  cam.follow = false;
  cam.update(0.1, target, DOWN);
  expect(cam.elevation()).toBe(-0.28);
  cam.dispose();
});
