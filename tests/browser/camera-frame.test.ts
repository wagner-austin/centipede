/**
 * The orbit camera's frame (src/camera.ts OrbitCam; board task 389b1076, A2): its up eases toward the
 * way out of the surface the followed body rides, as fast as the target eases, and the way az counts
 * from is carried with it by the least rotation, so the camera orbits the body up a trunk and under
 * a limb. Checked against three.js's own placing of the camera (its matrix after lookAt) and against
 * the world-up orbit worked by hand: on the level nothing moves; turned over, the camera stands below
 * the body and looks up at it, its screen's up the frame's way ahead, and stays square to the frame.
 * Each update turns the frame by under a right angle, closing at most a third of its gap, so the
 * least rotation it is carried by is never between opposite ups; and a push read through the real
 * camera runs on the surface where the screen shows it. Over open ground (no bark on the arm), so
 * the arm is never drawn in.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { FRAME_EASE_MOST, FRAME_EASE_RATE, OrbitCam, REACH_EASE_RATE } from "../../src/camera.js";
import { BODY_H, SEGMENTS, segS } from "../../src/dimensions.js";
import { Ground } from "../../src/ground.js";
import { cameraWish } from "../../src/input.js";
import { climbing, wishAlong } from "../../src/steering.js";
import { newPathPoint } from "../../src/trail.js";
import { seededRandom } from "../../src/world/random.js";
import { openTrees } from "../tree-fixtures.js";
import { makeGame } from "./page.js";

/** A following camera looking at the origin from 10 out, at az and el, its aspect square. */
function rig(az: number, el: number): { camera: THREE.PerspectiveCamera; cam: OrbitCam } {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500), cam = new OrbitCam(camera, document.createElement("div"), () => undefined, new Ground(openTrees()));
  cam.az = az; cam.el = el; cam.dist = 10;
  return { camera, cam };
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
  }
});

test("following a body that turns fully over, the camera ends below it looking up, its screen's up the frame's way ahead", () => {
  // the body's way out swung from +y through +z to -y over 300 frames, and held there 450 more; a
  // frame eases FRAME_EASE_RATE / 60 = 0.03 of its gap, so 450 frames leave it under 1e-5 off
  const { camera, cam } = rig(2.8, 0.66), target = new THREE.Vector3(0, 0, 0), goal = new THREE.Vector3();
  for (let k = 0; k <= 750; k++) {
    const a = Math.min(k, 300) / 300 * Math.PI;
    cam.update(1 / 60, target, goal.set(0, Math.cos(a), Math.sin(a)));
  }
  // below the body by el's share of the arm, 10 sin 0.66
  expect(camera.position.y).toBeCloseTo(-10 * Math.sin(0.66), 4);
  const { right, up, view } = axes(camera);
  // it looks at the body, and up from under it
  expect(view.distanceTo(target.clone().sub(camera.position).normalize())).toBeLessThan(1e-9);
  expect(view.y).toBeGreaterThan(0);
  // its own up is the frame's, turned over; the frame's way ahead is level in it and the screen's up
  // leans along it, U = u cos el + a sin el, and its right is square to both
  expect(cam.up.distanceTo(new THREE.Vector3(0, -1, 0))).toBeLessThan(1e-5);
  expect(camera.up.toArray()).toStrictEqual(cam.up.toArray());
  const ahead = cam.ahead(new THREE.Vector3());
  expect(Math.abs(ahead.dot(cam.up))).toBeLessThan(1e-12);
  expect(ahead.length()).toBeCloseTo(1, 12);
  expect(up.distanceTo(cam.up.clone().multiplyScalar(Math.cos(0.66)).addScaledVector(ahead, Math.sin(0.66)))).toBeLessThan(1e-9);
  expect(Math.abs(right.dot(ahead)) + Math.abs(right.dot(cam.up))).toBeLessThan(1e-9);
});

test("eases its up toward the surface's way out at FRAME_EASE_RATE in wall time, and its way ahead with it", () => {
  // dt = 1 / (10 * FRAME_EASE_RATE) eases a tenth of the gap: from +y toward +x the up goes to
  // (1, 9, 0) / sqrt 82, and the way ahead, level and square to it, turns with it about z
  const { cam } = rig(0, 0.5), target = new THREE.Vector3(), dt = 0.1 / FRAME_EASE_RATE;
  const before = cam.ahead(new THREE.Vector3());
  expect(before.toArray().map(v => v + 0)).toStrictEqual([0, 0, -1]);
  cam.update(dt, target, new THREE.Vector3(1, 0, 0));
  expect(cam.up.distanceTo(new THREE.Vector3(1, 9, 0).normalize())).toBeLessThan(1e-12);
  expect(cam.ahead(new THREE.Vector3()).distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-12);
  // not following, it holds its frame
  cam.follow = false;
  cam.update(dt, target, new THREE.Vector3(0, 0, 1));
  expect(cam.up.distanceTo(new THREE.Vector3(1, 9, 0).normalize())).toBeLessThan(1e-12);
});

test("turns its frame by under a right angle on every update, whatever the surface's way out and the step, by FRAME_EASE_MOST at most", () => {
  // the eased up worked by hand: (1 - s) u + s g, s = min(dt * FRAME_EASE_RATE, FRAME_EASE_MOST), made unit;
  // generated ups, goals (opposite ones too) and steps up to a whole second
  const next = seededRandom(389_202), { cam } = rig(0, 0.5), target = new THREE.Vector3();
  let most = 0, n = 0;
  for (let k = 0; k < 600; k++) {
    const g = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize();
    const goal = k % 5 === 0 ? cam.up.clone().negate() : g, dt = k % 3 === 0 ? next() : next() / 20, was = cam.up.clone();
    const s = Math.min(dt * FRAME_EASE_RATE, FRAME_EASE_MOST), want = was.clone().multiplyScalar(1 - s).addScaledVector(goal, s).normalize();
    cam.update(dt, target, goal);
    expect(cam.up.distanceTo(want)).toBeLessThan(1e-9);
    most = Math.max(most, was.angleTo(cam.up));
    n++;
  }
  expect(n).toBe(600);
  expect(most).toBeLessThan(Math.PI / 2);
  // a whole second toward +x closes FRAME_EASE_MOST (1/6) of the gap: (1, 5, 0) / sqrt 26, where the target lands on its goal
  const { cam: whole } = rig(0, 0.5), goal = new THREE.Vector3(4, 0, 0);
  whole.update(1, goal, new THREE.Vector3(1, 0, 0));
  expect(whole.up.distanceTo(new THREE.Vector3(1, 5, 0).normalize())).toBeLessThan(1e-12);
  expect(whole.target.toArray()).toStrictEqual([4, 0, 0]);
  // a way out exactly opposite turns it not at all
  const { cam: held } = rig(0, 0.5);
  held.update(1 / 60, target, new THREE.Vector3(0, -1, 0));
  expect(held.up.toArray().map(v => v + 0)).toStrictEqual([0, 1, 0]);
});

test("pulls the camera arm in immediately when bark intrudes, and eases back out smoothly once bark clears", () => {
  let limit = Infinity;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => (p.length() >= limit ? 0 : 10),
  });
  cam.az = 0; cam.el = 0; cam.dist = 10;
  const origin = new THREE.Vector3();
  cam.update(1 / 60, origin, cam.up);
  expect(camera.position.distanceTo(origin)).toBeCloseTo(10, 9);
  // bark intrudes at distance 4: snaps in immediately so it never clips into wood
  limit = 4;
  cam.update(1 / 60, origin, cam.up);
  const pulled = camera.position.distanceTo(origin);
  expect(pulled).toBeCloseTo(3.8, 9);
  // bark clears: eases back out at REACH_EASE_RATE rather than snapping straight to 10
  limit = Infinity;
  const dt = 0.1;
  cam.update(dt, origin, cam.up);
  expect(camera.position.distanceTo(origin)).toBeCloseTo(pulled + (10 - pulled) * dt * REACH_EASE_RATE, 9);
});

test("on a real Game's floor walk, over the soil's dips and slopes, the frame stays level and the target BODY_H straight under the body's middle, on every frame", () => {
  // the floor's steering is in plan, so the frame follows world up there (Centipede.groundUp); the
  // autopilot's own walk from the start, which tilts the body's ground over the soil, 20 s of it
  // ticked at 60 a second and drawn every fourth tick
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
  // the walk did cross ground that is not level, where a frame following the ground would tilt
  expect(tilted).toBeGreaterThan(30);
});

test("through the camera itself, a push on the surface its frame stands on runs where the screen shows it, fully inverted too, and turns smoothly past straight down", () => {
  // the camera's own screen-up and view from three.js's matrix; each moved along the view onto the
  // surface the frame stands on (U - V (n.U)/(n.V)) is the way a push up, or right, looks on screen
  const { camera, cam } = rig(2.8, 0.66), target = new THREE.Vector3(), goal = new THREE.Vector3();
  for (let k = 0; k <= 750; k++) {
    const a = Math.min(k, 300) / 300 * Math.PI;
    cam.update(1 / 60, target, goal.set(0, Math.cos(a), Math.sin(a)));
  }
  const { right, up, view } = axes(camera), n = cam.up.clone(), out = new THREE.Vector3();
  const onto = (axis: THREE.Vector3): THREE.Vector3 => axis.clone().addScaledVector(view, -axis.dot(n) / view.dot(n)).normalize();
  for (const [x, y] of [[0, -1], [1, 0], [0.6, 0.8], [-0.8, -0.6]] as const) {
    const wish = cameraWish({ x, y, mag: 1 }, cam);
    if (wish === null) throw new Error("TEST_WISH_MISSING");
    wishAlong(wish, n, out);
    expect(out.distanceTo(onto(right).multiplyScalar(x).addScaledVector(onto(up), -y).normalize())).toBeLessThan(1e-6);
  }
  // the way out swept through the frame's up, straight down, about two axes
  let most = 0, steps = 0;
  for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
    const wish = cameraWish({ x: 0.6, y: -0.8, mag: 1 }, cam), was = new THREE.Vector3();
    if (wish === null) throw new Error("TEST_WISH_MISSING");
    for (let i = 0; i <= 2000; i++) {
      wishAlong(wish, n.clone().applyAxisAngle(axis, -1 + i * 0.001), out);
      if (i > 0) { most = Math.max(most, out.angleTo(was)); steps++; }
      was.copy(out);
    }
  }
  expect(steps).toBe(4000);
  expect(most).toBeLessThan(0.0011);
});
