/**
 * The orbit camera's strictly gravity-relative frame (src/camera.ts OrbitCam; board task eea0ced1):
 * - horizon stays permanently level at world up (0, 1, 0) and azimuth/elevation never change from
 *   the surface under the centipede;
 * - screen-space pushes map through the camera's level azimuth frame onto floor, vertical trunk,
 *   and underside;
 * - intervening branches/trunks along the sightline leave player azimuth, elevation, and full
 *   distance completely calm without yanking the arm;
 * - only when the camera eye itself lands inside solid bark/rock does it step smoothly out along
 *   the arm, clamping immediately if the eased eye still sits inside solid and easing back out once clear.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import {
  FOLLOW_RATE, MAX_DIST, MAX_FOLLOW_LAG, MIN_DIST, OrbitCam, PULL_IN_RATE, REACH_EASE_RATE, START,
} from "../../src/camera.js";
import { BODY_H, SEGMENTS, segS } from "../../src/dimensions.js";
import { Ground } from "../../src/ground.js";
import { cameraWish } from "../../src/input.js";
import { climbing, wishAlong } from "../../src/steering.js";
import { terrainHeight } from "../../src/terrain.js";
import { newPathPoint } from "../../src/trail.js";
import { openTrees } from "../tree-fixtures.js";
import { makeGame } from "./page.js";

/** A following camera looking at the origin from 10 out, at az and el, its aspect square. */
function rig(az: number, el: number): { camera: THREE.PerspectiveCamera; cam: OrbitCam; elNode: HTMLDivElement } {
  const elNode = document.createElement("div");
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, elNode, () => undefined, new Ground(openTrees()));
  cam.az = az; cam.el = el; cam.dist = 10;
  return { camera, cam, elNode };
}

/** The camera's own axes as three.js placed it: its right, its screen-up and the way it looks. */
function axes(camera: THREE.PerspectiveCamera): { right: THREE.Vector3; up: THREE.Vector3; view: THREE.Vector3 } {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements, col = (c: number): THREE.Vector3 => new THREE.Vector3(e[4 * c] ?? NaN, e[4 * c + 1] ?? NaN, e[4 * c + 2] ?? NaN);
  return { right: col(0), up: col(1), view: col(2).negate() };
}

test("on the level, the camera stands where the world-up orbit puts it, exactly", () => {
  for (const [az, el] of [[2.8, 0.66], [-1.1, 0.06], [0.4, 1.45]] as const) {
    const { camera, cam } = rig(az, el), target = new THREE.Vector3(3, 1, -2);
    cam.target.copy(target);
    cam.update(1 / 60, target);
    const want = target.clone().add(new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(10));
    expect(camera.position.toArray()).toStrictEqual(want.toArray());
    expect(camera.up.toArray()).toStrictEqual([0, 1, 0]);
    cam.dispose();
  }
});

test("keeps world up (0, 1, 0), azimuth, and elevation fixed while smoothly tracking a moving goal within the leash", () => {
  const { camera, cam } = rig(0, 0.66), goal = new THREE.Vector3(0, 50, 0);
  cam.target.set(0, 47, 0);
  for (let k = 0; k < 60; k++) {
    cam.update(1 / 60, goal);
    expect(cam.up.toArray()).toStrictEqual([0, 1, 0]);
    expect(camera.up.toArray()).toStrictEqual([0, 1, 0]);
    expect([cam.az, cam.elevation()]).toStrictEqual([0, 0.66]);
  }
  expect(cam.target.y).toBeCloseTo(47 + 3 * (1 - Math.exp(-FOLLOW_RATE)), 6);
  // A sudden jump farther than MAX_FOLLOW_LAG is leashed cleanly so the bug never leaves the viewport.
  cam.target.set(0, 0, 0);
  cam.update(1 / 60, new THREE.Vector3(20, 0, 0));
  expect(cam.target.distanceTo(new THREE.Vector3(20, 0, 0))).toBeCloseTo(MAX_FOLLOW_LAG, 9);
  expect([cam.az, cam.elevation()]).toStrictEqual([0, 0.66]);
  const { right, up, view } = axes(camera);
  expect(view.distanceTo(cam.arm(new THREE.Vector3()).negate())).toBeLessThan(1e-9);
  expect(up.distanceTo(cam.screenUp(new THREE.Vector3()))).toBeLessThan(1e-9);
  expect(Math.abs(right.y)).toBeLessThan(1e-12);
  expect(cam.ahead(new THREE.Vector3()).toArray().map(v => v + 0)).toStrictEqual([0, 0, -1]);
  cam.dispose();
});

test("keeps azimuth, elevation, and full distance strictly fixed through intervening bark", () => {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500), elNode = document.createElement("div");
  // Intervening branch spans radius [2, 6] while camera eye sits in open air at radius 10
  const cam = new OrbitCam(camera, elNode, () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (p.length() >= 2 && p.length() <= 6 ? 0 : 10),
  });
  const startAz = Math.PI - 0.1;
  cam.setView(startAz, 0.4, 10);
  const origin = new THREE.Vector3();
  for (let k = 0; k < 60; k++) {
    cam.update(0.1, origin);
    expect(cam.az).toBe(startAz);
    expect(cam.elevation()).toBe(0.4);
    expect(camera.position.distanceTo(origin)).toBeCloseTo(10, 9);
  }
  cam.setView(1.2, -5, 100);
  expect([cam.az, cam.dist]).toStrictEqual([1.2, MAX_DIST]);
  cam.setView(1.2, 5, 0.01);
  expect(cam.dist).toBe(MIN_DIST);
  cam.dispose();
});

test("allows negative elevation to look up into the sky and up trees while keeping the camera above the soil floor", () => {
  const { camera, cam } = rig(0, -0.5);
  const floorGoal = new THREE.Vector3(0, 0.5, 0);
  cam.target.copy(floorGoal);
  cam.update(1 / 60, floorGoal);
  expect(camera.position.y).toBeCloseTo(terrainHeight(camera.position.x, camera.position.z) + 0.4, 9);
  const highGoal = new THREE.Vector3(0, 20, 0);
  cam.target.copy(highGoal);
  cam.update(1 / 60, highGoal);
  expect(camera.position.y).toBeCloseTo(20 + 10 * Math.sin(-0.5), 9);
  cam.dispose();
});

test("steps the eye smoothly out of solid bark via bisection, eases back out at REACH_EASE_RATE, and ignores intervening shells", () => {
  let solidLo = Infinity, solidHi = Infinity;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (p.z >= solidLo && p.z <= solidHi ? 0 : 10),
  });
  cam.az = 0; cam.el = 0; cam.dist = 10;
  const origin = new THREE.Vector3();
  cam.update(1 / 60, origin);
  expect(camera.position.z).toBeCloseTo(10, 9);

  // Intervening branch shell [4.13, 4.63] leaves open eye at z = 10 completely untouched
  solidLo = 4.13; solidHi = 4.63;
  cam.update(0.05, origin);
  expect(camera.position.z).toBeCloseTo(10, 9);

  // Thin shell covering only [9.5, 10.2] while dist = 10: eye enters shell so clear = 9.5, and
  // if dist shrinks while armReach is further out in open air (12 -> 10), pull-in eases at PULL_IN_RATE
  cam.dist = 12;
  solidLo = Infinity; solidHi = Infinity;
  for (let k = 0; k < 60; k++) cam.update(0.1, origin);
  expect(camera.position.z).toBeCloseTo(12, 3);
  cam.dist = 10;
  solidLo = 9.5; solidHi = 10.2;
  const beforeEaseIn = camera.position.z;
  const dtIn = 0.05;
  cam.update(dtIn, origin);
  const expectedIn = beforeEaseIn + (9.5 - beforeEaseIn) * (1 - Math.exp(-PULL_IN_RATE * dtIn));
  expect(camera.position.z).toBeCloseTo(expectedIn, 2);

  // Solid trunk [4.13, 20] containing the eased eye clamps immediately to bisected exterior (~4.13)
  solidLo = 4.13; solidHi = 20;
  cam.update(1 / 60, origin);
  expect(camera.position.z).toBeCloseTo(4.13, 2);

  // Trunk clears: eases back out exponentially toward dist (10) at REACH_EASE_RATE
  solidLo = Infinity; solidHi = Infinity;
  const beforeOut = camera.position.z;
  const dtOut = 0.1;
  cam.update(dtOut, origin);
  expect(camera.position.z).toBeCloseTo(beforeOut + (10 - beforeOut) * (1 - Math.exp(-REACH_EASE_RATE * dtOut)), 6);
  cam.dispose();
});

test("on a real Game's floor walk, over the soil's dips and slopes, the frame stays level and the target eases smoothly toward BODY_H under the middle", () => {
  const g = makeGame(), mid = Math.floor(SEGMENTS / 2), centre = new THREE.Vector3(), under = newPathPoint();
  let frames = 0, tilted = 0;
  for (let k = 0; k < 300; k++) {
    for (let i = 0; i < 4; i++) g.tick(1 / 60);
    g.render(4 / 60);
    const p = g.bug.body.seg(mid);
    if (climbing(g.bug.trail.under(segS(mid), under))) break;
    expect(g.cam.up.toArray()).toStrictEqual([0, 1, 0]);
    expect(g.camera.up.toArray()).toStrictEqual([0, 1, 0]);
    expect(g.bug.centre(centre).toArray()).toStrictEqual([p.x, p.y - BODY_H, p.z]);
    if (p.ground.y < 1 - 1e-4) tilted++;
    frames++;
  }
  expect(frames).toBe(300);
  expect(tilted).toBeGreaterThan(30);
  g.dispose();
});

test("through the level world-up camera, screen pushes map cleanly onto floor, vertical trunk and underside", () => {
  const { camera, cam } = rig(0, 0.66), target = new THREE.Vector3(), out = new THREE.Vector3();
  cam.update(1 / 60, target);
  const { right } = axes(camera);
  const wFloor = cameraWish({ x: 0, y: -1, mag: 1 }, cam);
  const dFloor = cameraWish({ x: 1, y: 0, mag: 1 }, cam);
  if (wFloor === null || dFloor === null) throw new Error("TEST_WISH_MISSING");
  wishAlong(wFloor, new THREE.Vector3(0, 1, 0), out);
  expect(out.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-9);
  wishAlong(dFloor, new THREE.Vector3(0, 1, 0), out);
  expect(out.distanceTo(right)).toBeLessThan(1e-9);
  wishAlong(wFloor, new THREE.Vector3(0, 0, 1), out);
  expect(out.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
  wishAlong(dFloor, new THREE.Vector3(0, 0, 1), out);
  expect(out.distanceTo(right)).toBeLessThan(1e-9);
  wishAlong(wFloor, new THREE.Vector3(0, -1, 0), out);
  expect(out.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-9);
  cam.dispose();
});

test("defaults further back from the centipede and zooms out past the default up to MAX_DIST", () => {
  const elNode = document.createElement("div");
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, elNode, () => undefined, new Ground(openTrees()));
  expect(START.dist).toBe(52);
  expect(MAX_DIST).toBe(96);
  expect(MAX_DIST).toBeGreaterThan(START.dist);
  expect(cam.dist).toBe(START.dist);
  elNode.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
  expect(cam.dist).toBeGreaterThan(START.dist);
  expect(cam.dist).toBeLessThan(MAX_DIST);
  elNode.dispatchEvent(new WheelEvent("wheel", { deltaY: 10000 }));
  expect(cam.dist).toBe(MAX_DIST);
  cam.dispose();
});
