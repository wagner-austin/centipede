/**
 * The camera's arm against the wood's deep side (board task 389b1076): Ground.barkClearance reads
 * -Infinity deep in a trunk's wood, where it read Infinity, and OrbitCam's arm walk only compares it
 * with BARK_MARGIN, so the camera stays at a finite place. The 10 cm box stood at SCALE is wall in
 * every cell under it, so no walkable top over it stops the arm and only the wood's gap does: from
 * deep in it the arm stops at its first unit, never walking out through the wood to its side, and from
 * outside BARK_MARGIN short of the side, at the step worked by hand.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BARK_MARGIN, OrbitCam } from "../../src/camera.js";
import { Ground } from "../../src/ground.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { buildScan, standTree } from "../../src/tree-shape.js";
import { SCALE, boxMesh, tree } from "../tree-fixtures.js";

/** A camera over a wide box at the origin (x, z within 84, y -84 to 168), its arm low (el 0.06) and level with az, 17 long. */
function rig(az: number, target: THREE.Vector3): { camera: THREE.PerspectiveCamera; cam: OrbitCam } {
  const wide = buildScan("wide", boxMesh(-0.15, 0.15, -0.15, 0.3, -0.15, 0.15));
  const ground = new Ground(new TreeLayout([tree(standTree(wide, SCALE, 0))]));
  const camera = new THREE.PerspectiveCamera(50, 1), cam = new OrbitCam(camera, document.createElement("div"), () => {}, ground);
  cam.follow = false;
  cam.az = az;
  cam.el = 0.06;
  cam.dist = 17;
  cam.target.copy(target);
  cam.update(0, target, cam.up);
  return { camera, cam };
}

describe("the camera's arm", () => {
  test("from deep in a trunk's wood stops at its first unit, the step before it, at a finite place", () => {
    // (0, 40, 0) is 84 from each side of the box (SCALE x 0.15 m x 400/3), past the 56 searched,
    // and every step along +x out to 17 is deeper than BARK_MARGIN in the wood: the arm walk's first
    // step, 1, reads -Infinity, so it stops at 1 - 0.2
    const target = new THREE.Vector3(0, 40, 0), { camera, cam } = rig(Math.PI / 2, target);
    cam.dispose();
    expect([camera.position.x, camera.position.y, camera.position.z].every(Number.isFinite)).toBe(true);
    expect(camera.position.distanceTo(target)).toBeCloseTo(0.8, 9);
  });

  test("from outside stops BARK_MARGIN short of the box's side, at the arm's last step clear of it", () => {
    // from (96, 40, 0) along -x the arm's step t stands at x = 96 - cos(0.06) t, clear of the side at
    // x = 84 by 12 - cos(0.06) t; the first step from 1 by 0.2 within BARK_MARGIN of it is the one past
    // (12 - BARK_MARGIN) / cos(0.06), and the camera sits a step before it
    const target = new THREE.Vector3(96, 40, 0), { camera, cam } = rig(-Math.PI / 2, target);
    cam.dispose();
    const side = 84 * Math.fround(0.15) / 0.15;
    let t = 1;
    while ((96 - side) - Math.cos(0.06) * t >= BARK_MARGIN) t += 0.2;
    expect(camera.position.distanceTo(target)).toBeCloseTo(t - 0.2, 9);
  });
});
