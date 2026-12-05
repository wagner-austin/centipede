/**
 * The orbit camera and the trees' bark (src/camera.ts OrbitCam): its arm, swung toward a trunk, stops
 * short of the bark by BARK_MARGIN, at the last ARM_STEP that keeps it so far clear, and with no bark on
 * the arm it sits out at its whole distance. The trunk is a real box solid (tests/tree-fixtures.ts) stood
 * at the game's scale in a real Ground, so the clearance it keeps is the contact queries' own.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { BARK_MARGIN, OrbitCam } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { METRE, standTree } from "../../src/tree-shape.js";
import { box, openTrees } from "../tree-fixtures.js";

// the box at scale 4.2, its foot at the origin: its sides stand 0.05 m x 560 = 28 units from its axis,
// and it rises 0.2 m x 560 = 112 units
const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE;
/** The arm's step along its length (camera.ts ARM_STEP): the camera stops on one. */
const STEP = 0.2;

/** An orbit camera over `ground`, looking at (40, 5, 0) from `dist` along an arm swung by `az`, level. */
function placed(ground: Ground, az: number, dist: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500), cam = new OrbitCam(camera, document.createElement("div"), () => undefined, ground);
  cam.follow = false;
  cam.target.set(40, 5, 0);
  cam.el = 0;
  cam.az = az;
  cam.dist = dist;
  cam.update(1 / 60, cam.target, cam.up);
  return camera;
}

test("swung toward a trunk, stops on the last step of its arm that keeps BARK_MARGIN clear of the bark", () => {
  const ground = new Ground(new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), SCALE, 0) }]));
  // az -pi/2 swings the arm along -x, from 12 units off the box's +x side straight at it: 30 out would
  // put the camera 18 inside the wood
  const at = placed(ground, -Math.PI / 2, 30).position;
  expect([at.y, at.z].map(v => Number(v.toFixed(9)) + 0)).toStrictEqual([5, 0]);
  expect(ground.barkClearance(at)).toBeGreaterThanOrEqual(BARK_MARGIN);
  expect(ground.barkClearance(at.clone().add(new THREE.Vector3(-STEP, 0, 0)))).toBeLessThan(BARK_MARGIN);
  // so it sits outside the box's side, within a step and the margin of it
  expect(at.x).toBeGreaterThan(SIDE);
  expect(at.x).toBeLessThan(SIDE + BARK_MARGIN + STEP + 1);
});

test("with no bark on its arm, sits out at its whole distance", () => {
  // the arm swung away from the box, and a world with no tree at all
  const trunk = new Ground(new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), SCALE, 0) }]));
  const away = placed(trunk, Math.PI / 2, 30).position, open = placed(new Ground(openTrees()), -Math.PI / 2, 30).position;
  expect([away, open].map(p => p.toArray().map(v => Number(v.toFixed(9)) + 0))).toStrictEqual([[70, 5, 0], [10, 5, 0]]);
});

test("uses cos(el)*sin(az) at oblique azimuth, probes at t === distance, and allows exact BARK_MARGIN", () => {
  // oblique azimuth and elevation where sin(az) !== 1 and cos(el) !== 1
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, { barkClearance: (): number => BARK_MARGIN });
  cam.follow = false;
  cam.target.set(0, 0, 0);
  cam.az = 0.7;
  cam.el = 0.4;
  cam.dist = 10;
  cam.update(1 / 60, cam.target, cam.up);
  // exact BARK_MARGIN clearance stays at full distance (kills < -> <=) and verifies cos(el)*sin(az)
  expect(camera.position.x).toBeCloseTo(10 * Math.cos(0.4) * Math.sin(0.7), 9);
  expect(camera.position.y).toBeCloseTo(10 * Math.sin(0.4), 9);
  expect(camera.position.z).toBeCloseTo(10 * Math.cos(0.4) * Math.cos(0.7), 9);

  // distance === ARM_START (1): bark closer than BARK_MARGIN right at t = 1 must pull in to 1 - STEP
  const closeCam = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const pulled = new OrbitCam(closeCam, document.createElement("div"), () => undefined, { barkClearance: (): number => BARK_MARGIN - 0.01 });
  pulled.follow = false;
  pulled.target.set(0, 0, 0);
  pulled.az = 0;
  pulled.el = 0;
  pulled.dist = 1;
  pulled.update(1 / 60, pulled.target, pulled.up);
  expect(closeCam.position.z).toBeCloseTo(1 - STEP, 9);
});

test("when following, lifts out along the surface normal if the first arm step still sits in bark, capped by distance", () => {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const cam = new OrbitCam(camera, document.createElement("div"), () => undefined, {
    barkClearance: (p: THREE.Vector3): number => p.y - 0.1,
  });
  cam.az = 0; cam.el = 0; cam.dist = 2;
  const origin = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  cam.update(1 / 60, origin, up);
  expect(camera.position.y).toBeGreaterThanOrEqual(BARK_MARGIN + 0.1);
  expect(camera.position.y).toBeLessThanOrEqual(BARK_MARGIN + 0.1 + STEP);
  cam.dispose();

  const stuckCam = new THREE.PerspectiveCamera(42, 1, 0.03, 500);
  const stuck = new OrbitCam(stuckCam, document.createElement("div"), () => undefined, {
    barkClearance: (): number => -Infinity,
  });
  stuck.az = 0; stuck.el = 0; stuck.dist = 1;
  stuck.update(1 / 60, origin, up);
  expect(stuckCam.position.y).toBeCloseTo(1, 9);
  stuck.dispose();
});
