/**
 * The orbit camera's smoothed way out turns right round (src/camera.ts turnToward and OrbitCam.update;
 * board task 49ea142d). The way out of the surface under the followed body is eased toward each
 * frame's at UP_SMOOTH_RATE, and the under-limb swing reads its world y (camera-under.test.ts). Eased
 * as a straight-line blend made unit again, it never left a way out exactly opposite the new one and
 * crept away from one nearly opposite; turned along the great circle between them, the angle left
 * shrinks by the frame's share whatever its size. Every expected value is worked by hand from the
 * angle and the share.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { OrbitCam, UP_SMOOTH_RATE, elevationShare, turnToward } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { openTrees } from "../tree-fixtures.js";

const DEGREE = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

/** How far `got` is from (x, y, z). */
const off = (got: THREE.Vector3, x: number, y: number, z: number): number => got.distanceTo(new THREE.Vector3(x, y, z));

/** A camera following `target` from 10 out at az 0.7, 0.28 above the level, in open air, its way out settled on world up. */
function following(target: THREE.Vector3): OrbitCam {
  const cam = new OrbitCam(new THREE.PerspectiveCamera(42, 1, 0.03, 500), document.createElement("div"), () => undefined, new Ground(openTrees()));
  cam.setView(0.7, 0.28, 10);
  cam.target.copy(target);
  cam.update(0.1, target, UP);
  return cam;
}

test("a turn covers its share of the angle along the great circle to the goal", () => {
  const aside = new THREE.Vector3(0, 0, 1);
  // a third of the quarter turn from +y to +x is 30 degrees: (sin 30, cos 30, 0)
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 1 / 3, aside), 0.5, Math.sqrt(3) / 2, 0)).toBeLessThan(1e-12);
  // all of it arrives, none of it stays
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 1, aside), 1, 0, 0)).toBeLessThan(1e-12);
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 0, aside), 0, 1, 0)).toBeLessThan(1e-12);
  // a quarter of the way to a goal a degree short of opposite is 44.75 degrees toward it, where the
  // straight-line blend (0.75 (0, 1) + 0.25 (sin 179, cos 179), made unit) turned half a degree
  const nearly = new THREE.Vector3(Math.sin(179 * DEGREE), Math.cos(179 * DEGREE), 0);
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), nearly, 0.25, aside), Math.sin(44.75 * DEGREE), Math.cos(44.75 * DEGREE), 0)).toBeLessThan(1e-12);
  // already there, it is the goal itself
  const goal = new THREE.Vector3(0.6, 0.8, 0);
  expect(turnToward(new THREE.Vector3(0.6, 0.8, 0), goal, 0.3, aside).toArray()).toStrictEqual([0.6, 0.8, 0]);
});

test("a goal exactly opposite is turned to past the aside, and past world up where the aside is in line", () => {
  // a quarter of the half turn from +y to -y is 45 degrees, toward the aside +z
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), DOWN, 0.25, new THREE.Vector3(0, 0, 1)), 0, Math.SQRT1_2, Math.SQRT1_2)).toBeLessThan(1e-12);
  // toward an aside that leans: only its part square to the direction counts, here -x
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), DOWN, 0.5, new THREE.Vector3(-0.6, 0.8, 0)), -1, 0, 0)).toBeLessThan(1e-12);
  // from +z to -z with the aside +z itself: half of the half turn stands on world up
  expect(off(turnToward(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1), 0.5, new THREE.Vector3(0, 0, 1)), 0, 1, 0)).toBeLessThan(1e-12);
  // and all of it is the goal
  expect(off(turnToward(new THREE.Vector3(0, 1, 0), DOWN, 1, new THREE.Vector3(0, 0, 1)), 0, -1, 0)).toBeLessThan(1e-12);
});

test("a followed body set from the floor to a limb's underside turns the camera's way out right round at UP_SMOOTH_RATE", () => {
  const target = new THREE.Vector3(3, 50, -2), cam = following(target);
  expect(UP_SMOOTH_RATE).toBe(6);
  expect(cam.elevation()).toBe(0.28);
  // each frame of 0.1 s leaves exp(-0.6) of the angle: after n frames the way out stands pi (1 - exp(-0.6 n))
  // from world up, its world y the cosine of that, and the arm keeps elevationShare of its 0.28: all of it
  // after one frame (81.2 degrees, y 0.153), -0.73 of it after two (125.8 degrees, y -0.585)
  for (let n = 1; n <= 12; n++) {
    cam.update(0.1, target, DOWN);
    expect(cam.elevation()).toBeCloseTo(0.28 * elevationShare(Math.cos(Math.PI * (1 - Math.exp(-0.6 * n)))), 9);
  }
  expect(elevationShare(Math.cos(Math.PI * (1 - Math.exp(-0.6))))).toBe(1);
  expect(elevationShare(Math.cos(Math.PI * (1 - Math.exp(-1.2))))).toBeCloseTo(-0.73, 3);
  // and it ends as far below the body as it was chosen above
  for (let n = 0; n < 60; n++) cam.update(0.1, target, DOWN);
  expect(cam.elevation()).toBeCloseTo(-0.28, 12);
  cam.dispose();
});

test("a way out a degree short of opposite is turned to at the same rate", () => {
  const target = new THREE.Vector3(3, 50, -2), cam = following(target);
  const nearly = new THREE.Vector3(0, Math.cos(179 * DEGREE), Math.sin(179 * DEGREE));
  cam.update(0.1, target, nearly);
  cam.update(0.1, target, nearly);
  // 179 (1 - exp(-1.2)) = 125.1 degrees from world up after two frames, where the blend had turned 28.5
  expect(cam.elevation()).toBeCloseTo(0.28 * elevationShare(Math.cos(179 * DEGREE * (1 - Math.exp(-1.2)))), 9);
  expect(cam.elevation()).toBeLessThan(-0.19);
  cam.dispose();
});
