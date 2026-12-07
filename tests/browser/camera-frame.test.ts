/**
 * The orbit camera's world-up frame (src/camera.ts OrbitCam; board task e92fc919): the horizon stays
 * permanently level at (0, 1, 0) regardless of bark surface normals, screen-space pushes map through
 * the camera's view plane (arm and screenUp) onto whatever surface the head rides (floor, vertical
 * trunk, overhang), lagged targets on steep bark stay clear of wood before arm probing, and when
 * steep bark intrudes below ORBIT_CLEAR_SHARE the camera smoothly orbits toward the open side
 * bounded within ORBIT_MAX_SWING of the player's azimuth, leaving unobstructed views untouched
 * and pausing while dragging.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import {
  MAX_DIST, MIN_DIST, ORBIT_CLEAR_CAP, ORBIT_CLEAR_RATE, ORBIT_CLEAR_SHARE, ORBIT_MAX_SWING, OrbitCam, PULL_IN_RATE, REACH_EASE_RATE, START, TARGET_CLEAR,
} from "../../src/camera.js";
import { BODY_H, SEGMENTS, segS } from "../../src/dimensions.js";
import { Ground } from "../../src/ground.js";
import { cameraWish } from "../../src/input.js";
import { climbing, wishAlong } from "../../src/steering.js";
import { newPathPoint } from "../../src/trail.js";
import { openTrees } from "../tree-fixtures.js";
import { terrainHeight } from "../../src/terrain.js";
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
  // the arm out from the target, (cos el sin az, sin el, cos el cos az), worked by hand
  for (const [az, el] of [[2.8, 0.66], [-1.1, 0.06], [0.4, 1.45]] as const) {
    const { camera, cam } = rig(az, el), target = new THREE.Vector3(3, 1, -2), level = new THREE.Vector3(0, 1, 0);
    cam.target.copy(target);
    cam.update(1 / 60, target, level);
    const want = target.clone().add(new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(10));
    expect(camera.position.toArray()).toStrictEqual(want.toArray());
    expect(camera.up.toArray()).toStrictEqual([0, 1, 0]);
    cam.dispose();
  }
});

test("keeps world up (0, 1, 0) permanently even as the surface normal rotates through vertical and inverted", () => {
  // 50 up, as a limb is: under it the arm swings 10 sin 0.66 = 6.1 below the body (camera-under.test.ts),
  // which 5 over the soil would be under the ground, where the camera is held above it instead
  const { camera, cam } = rig(0, 0.66), target = new THREE.Vector3(0, 50, 0), goal = new THREE.Vector3();
  for (let k = 0; k <= 120; k++) {
    const a = (k / 120) * Math.PI;
    cam.update(1 / 60, target, goal.set(0, Math.cos(a), Math.sin(a)));
    expect(cam.up.toArray()).toStrictEqual([0, 1, 0]);
    expect(camera.up.toArray()).toStrictEqual([0, 1, 0]);
  }
  const { right, up, view } = axes(camera);
  expect(view.distanceTo(cam.arm(new THREE.Vector3()).negate())).toBeLessThan(1e-9);
  expect(up.distanceTo(cam.screenUp(new THREE.Vector3()))).toBeLessThan(1e-9);
  expect(Math.abs(right.y)).toBeLessThan(1e-12);
  expect(cam.ahead(new THREE.Vector3()).toArray().map(v => v + 0)).toStrictEqual([0, 0, -1]);
  cam.dispose();
});

test("orbits toward a steep trunk's open side within ORBIT_MAX_SWING when bark blocks, leaves unobstructed views untouched, and pauses while dragging", () => {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500), elNode = document.createElement("div");
  // Bark blocks the arm past distance 2 while blocked is true; +z is the open normal.
  let blocked = true;
  const cam = new OrbitCam(camera, elNode, () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (blocked && p.length() > 2 ? 0 : 10),
  });
  cam.setView(Math.PI - 0.1, 0.4, 10);
  const origin = new THREE.Vector3(), trunkNormal = new THREE.Vector3(0, 0, 1);
  // Blocked below ORBIT_CLEAR_SHARE: eases smoothly toward anchorAz - ORBIT_MAX_SWING at ORBIT_CLEAR_RATE
  const azBefore = cam.az;
  cam.update(0.1, origin, trunkNormal);
  expect(azBefore - cam.az).toBeCloseTo(ORBIT_MAX_SWING * (1 - Math.exp(-0.1 * ORBIT_CLEAR_RATE)), 9);
  expect(ORBIT_CLEAR_SHARE).toBe(0.55);
  // Even after sustained obstruction, auto-orbit never winds past ORBIT_MAX_SWING from the player's anchor
  for (let k = 0; k < 100; k++) cam.update(0.1, origin, trunkNormal);
  expect(Math.abs(azBefore - cam.az)).toBeCloseTo(ORBIT_MAX_SWING, 4);

  // Unobstructed arm at any azimuth offset: leaves player azimuth completely untouched
  blocked = false;
  cam.setView(Math.PI - 0.2, 0.4, 10);
  const openBefore = cam.az;
  cam.update(0.1, origin, trunkNormal);
  expect(cam.az).toBe(openBefore);

  // While dragging, auto-orbit pauses even when bark blocks the arm, and dragging updates the anchor
  blocked = true;
  cam.setView(Math.PI - 0.1, 0.4, 10);
  const dragBefore = cam.az;
  elNode.setPointerCapture = (): void => undefined;
  elNode.releasePointerCapture = (): void => undefined;
  elNode.hasPointerCapture = (): boolean => true;
  elNode.dispatchEvent(new PointerEvent("pointerdown", { button: 0, pointerId: 1, clientX: 100, clientY: 100 }));
  cam.update(0.1, origin, trunkNormal);
  expect(cam.az).toBe(dragBefore);
  elNode.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
  cam.update(0.1, origin, trunkNormal);
  expect(cam.az).toBeLessThan(dragBefore);
  cam.dispose();
});

test("lifts a lagged target continuously out of steep bark up to TARGET_CLEAR (capped by ARM_START)", () => {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => p.z,
  });
  cam.az = 0; cam.el = 0.2; cam.dist = 10;
  // Target sits buried at z = -0.15 on a trunk whose outward normal is +z: lifts continuously to exact TARGET_CLEAR
  cam.target.set(0, 5, -0.15);
  cam.update(1 / 60, new THREE.Vector3(0, 5, -0.15), new THREE.Vector3(0, 0, 1));
  expect(cam.target.z).toBeCloseTo(TARGET_CLEAR, 6);
  expect(camera.position.distanceTo(cam.target)).toBeCloseTo(10, 9);
  // Deeply buried target caps target lift at ARM_START = 1
  cam.target.set(0, 5, -5);
  cam.update(1 / 60, new THREE.Vector3(0, 5, -5), new THREE.Vector3(0, 0, 1));
  expect(cam.target.z).toBeCloseTo(-4, 6);
  // setView clamps elevation and zoom to valid bounds
  cam.setView(1.2, -5, 100);
  expect([cam.az, cam.dist]).toStrictEqual([1.2, MAX_DIST]);
  cam.setView(1.2, 5, 0.01);
  expect(cam.dist).toBe(MIN_DIST);
  cam.dispose();
});

test("allows negative elevation to look up into the sky and up trees while keeping the camera above the soil floor", () => {
  const { camera, cam } = rig(0, -0.5);
  // Near the floor, negative elevation clamps above terrainHeight + 0.4 rather than going underground
  const floorGoal = new THREE.Vector3(0, 0.5, 0);
  cam.target.copy(floorGoal);
  cam.update(1 / 60, floorGoal, new THREE.Vector3(0, 1, 0));
  expect(camera.position.y).toBeCloseTo(terrainHeight(camera.position.x, camera.position.z) + 0.4, 9);
  // High up a trunk, negative elevation sits cleanly below the target looking up
  const highGoal = new THREE.Vector3(0, 20, 0);
  cam.target.copy(highGoal);
  cam.update(1 / 60, highGoal, new THREE.Vector3(0, 1, 0));
  expect(camera.position.y).toBeCloseTo(20 + 10 * Math.sin(-0.5), 9);
  cam.dispose();
});

test("bisects following arm reach continuously and eases both pull-in and release smoothly without single-frame snaps", () => {
  let limit = Infinity, solid = false;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (p.z >= limit && (solid || p.z <= limit + 0.5) ? 0 : 10),
  });
  cam.az = 0; cam.el = 0; cam.dist = 10;
  const origin = new THREE.Vector3();
  cam.update(1 / 60, origin, cam.up);
  expect(camera.position.distanceTo(origin)).toBeCloseTo(10, 9);
  // Thin bulge intrudes at z = 4.13 while camera stays in open air: bisects ~4.13 and eases in at PULL_IN_RATE
  limit = 4.13;
  const dtIn = 0.05;
  cam.update(dtIn, origin, cam.up);
  const pulled = camera.position.z;
  const expectedIn = 10 + (4.13 - 10) * (1 - Math.exp(-PULL_IN_RATE * dtIn));
  expect(pulled).toBeCloseTo(expectedIn, 2);
  expect(pulled).toBeGreaterThan(5); // no instant 1-frame snap to 4.13
  // Transient bark right at t = ARM_START (1.0) eases in gently rather than teleporting to 0.8 in one frame
  limit = 1.0;
  cam.update(1 / 60, origin, cam.up);
  expect(camera.position.z).toBeGreaterThan(4);
  // Solid trunk containing the eased camera position clamps immediately to bisected clear (~4.13) so it never sits in wood
  limit = 4.13; solid = true;
  cam.update(1 / 60, origin, cam.up);
  expect(camera.position.z).toBeCloseTo(4.13, 2);
  // Bark clears: eases back out exponentially at REACH_EASE_RATE
  limit = Infinity; solid = false;
  const beforeOut = camera.position.z;
  const dtOut = 0.1;
  cam.update(dtOut, origin, cam.up);
  expect(camera.position.z).toBeCloseTo(beforeOut + (10 - beforeOut) * (1 - Math.exp(-REACH_EASE_RATE * dtOut)), 6);
  cam.dispose();
});

test("on a real Game's floor walk, over the soil's dips and slopes, the frame stays level and the target BODY_H straight under the body's middle, on every frame", () => {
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
  cam.update(1 / 60, target, new THREE.Vector3(0, 1, 0));
  const { right } = axes(camera);
  // Floor (n = +y): W goes -z, D goes +x (camera right)
  const wFloor = cameraWish({ x: 0, y: -1, mag: 1 }, cam);
  const dFloor = cameraWish({ x: 1, y: 0, mag: 1 }, cam);
  if (wFloor === null || dFloor === null) throw new Error("TEST_WISH_MISSING");
  wishAlong(wFloor, new THREE.Vector3(0, 1, 0), out);
  expect(out.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-9);
  wishAlong(dFloor, new THREE.Vector3(0, 1, 0), out);
  expect(out.distanceTo(right)).toBeLessThan(1e-9);
  // Vertical trunk facing camera (n = +z): W climbs straight up (+y), S climbs straight down (-y), D goes right (+x)
  wishAlong(wFloor, new THREE.Vector3(0, 0, 1), out);
  expect(out.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
  wishAlong(dFloor, new THREE.Vector3(0, 0, 1), out);
  expect(out.distanceTo(right)).toBeLessThan(1e-9);
  // Branch underside (n = -y): W runs +z, continuous with the camera's screen-up
  wishAlong(wFloor, new THREE.Vector3(0, -1, 0), out);
  expect(out.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-9);
  cam.dispose();
});

test("defaults further back from the centipede and zooms out past the default up to MAX_DIST", () => {
  const elNode = document.createElement("div");
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, elNode, () => undefined, new Ground(openTrees()));
  expect(START.dist).toBe(36);
  expect(MAX_DIST).toBe(72);
  expect(MAX_DIST).toBeGreaterThan(START.dist);
  expect(ORBIT_CLEAR_CAP).toBe(24);
  expect(cam.dist).toBe(START.dist);
  elNode.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
  expect(cam.dist).toBeGreaterThan(START.dist);
  expect(cam.dist).toBeLessThan(MAX_DIST);
  elNode.dispatchEvent(new WheelEvent("wheel", { deltaY: 10000 }));
  expect(cam.dist).toBe(MAX_DIST);
  cam.dispose();

  // At default distance (36), distant bark past ORBIT_CLEAR_CAP * ORBIT_CLEAR_SHARE (13.2) leaves azimuth steady, while closer bark orbits
  let wall = 15;
  const climbCam = new OrbitCam(new THREE.PerspectiveCamera(42, 1, 0.03, 500), document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (p.length() > wall ? 0 : 10),
  });
  climbCam.setView(Math.PI - 0.1, 0.4, START.dist);
  const origin = new THREE.Vector3(), trunkNormal = new THREE.Vector3(0, 0, 1);
  const steadyAz = climbCam.az;
  climbCam.update(0.1, origin, trunkNormal);
  expect(climbCam.az).toBe(steadyAz);
  wall = 12;
  climbCam.update(0.1, origin, trunkNormal);
  expect(climbCam.az).toBeLessThan(steadyAz);
  climbCam.dispose();
});
