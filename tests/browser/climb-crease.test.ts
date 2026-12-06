/**
 * A climb along a concave crease (board task 389b1076 A2): the ell fixture (tests/tree-fixtures.ts) at
 * SCALE is the box, 28 either side of its axis and 112 high, with an arm along +x from its +x face over
 * z -28 to -11.2, so the box's +x face (x 28) and the arm's +z face (z -11.2) meet in an inside corner
 * running straight up at (28, -11.2). A centipede driven as the page drives it, the stick held up
 * under an orbit camera following the body (cameraWish, OrbitCam.update every drawn frame of four
 * ticks), walks from the open soil into that corner and climbs the box's face with the arm's face
 * standing across its left legs: the case where a leg's spot falls inside the face across its stance
 * (Body.drop). Every leg stays out of the wood and none is stretched past its reach.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { OrbitCam } from "../../src/camera.js";
import { Centipede } from "../../src/centipede.js";
import { BUG_SCALE } from "../../src/dimensions.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../../src/feeler-motion.js";
import { Ground } from "../../src/ground.js";
import { cameraWish } from "../../src/input.js";
import { buildModel } from "../../src/model.js";
import { climbing } from "../../src/steering.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { standTree } from "../../src/tree-shape.js";
import { SCALE, ell, tree } from "../tree-fixtures.js";

/** The box's +x face and the arm's +z face, in units at SCALE: 5 cm and -2 cm at 5.6 units a cm. */
const FACE_X = 28, ARM_Z = -11.2;
/** Ticks drawn as one frame, each 1/60 s of the wall clock, as the page's loop runs them. */
const TICKS = 4, DT = 1 / 60;

test("driven up into the ell's inside corner, it climbs the box's face along the crease with every leg out of the wood", () => {
  const ground = new Ground(new TreeLayout([tree(standTree(ell(), SCALE, 0))]));
  // on the open soil off the corner, facing it: 62 out along x and 61 along z
  const bug = new Centipede(buildModel(new THREE.Scene()), ground, [], { x: 90, z: 50, heading: -3 * Math.PI / 4 }, new Feelers(FEELER_RATE, ANTENNA_REACH));
  const cam = new OrbitCam(new THREE.PerspectiveCamera(50, 1), document.createElement("div"), () => undefined, ground);
  cam.az = Math.PI / 4; cam.el = 0.5; cam.dist = 12;
  const c = new THREE.Vector3(), u = new THREE.Vector3();
  cam.update(0, bug.centre(c), bug.groundUp(u));
  bug.steer.auto = false;
  // frames with the head on the box's face within 2 of the arm's, so beside the crease
  let alongCrease = 0, top = 0;
  for (let k = 0; k < 210; k++) {
    for (let i = 0; i < TICKS; i++) {
      bug.steer.drive = cameraWish({ x: 0, y: -1, mag: 1 }, cam);
      bug.update(DT);
    }
    cam.update(TICKS * DT, bug.centre(c), bug.groundUp(u));
    const h = bug.trail.head;
    if (climbing(h) && Math.abs(h.x - FACE_X) < 0.5 && Math.abs(h.z - ARM_Z) < 2 * BUG_SCALE) { alongCrease++; top = Math.max(top, h.y); }
  }
  const s = bug.stats;
  console.log(`CREASE alongCrease ${String(alongCrease)} top ${top.toFixed(1)} in ${String(s.legInSurface)} over ${String(s.stretchOver)} missed ${String(s.missedFootholds)} forced ${String(s.forcedSteps)} nf ${String(s.nonFinite)}`);
  expect(alongCrease).toBeGreaterThan(20);
  expect([s.legInSurface, s.stretchOver, s.nonFinite]).toStrictEqual([0, 0, 0]);
});
