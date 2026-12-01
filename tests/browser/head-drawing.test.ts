import { heading } from "../pose-fixture.js";
/**
 * Where the head is drawn, read back from the real scene a game renders in Chromium: after walking,
 * the head's world matrix, as the renderer's own update of the scene leaves it, is the head pose's
 * (trunk-end position, yaw, pitch and roll, trail.ts poseMatrix), so the drawn head is where the
 * feelers socketed in it are laid from.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { poseMatrix } from "../../src/trail.js";
import { makeGame, sceneObject } from "./page.js";

test("after a walk the head is drawn at its pose, the scene's own update carrying its matrix into the world", () => {
  const g = makeGame();
  for (let f = 0; f < 90; f++) { g.stick.updatePosition(0.3, -0.35); g.tick(1 / 60); }
  // the renderer updates the scene this way at every render
  g.scene.updateMatrixWorld();
  const want = new THREE.Matrix4();
  poseMatrix(g.bug.headPose, want, new THREE.Quaternion());
  const drawn = sceneObject(g, "head", THREE.Group).matrixWorld.elements;
  want.elements.forEach((v, k) => { expect(drawn[k]).toBeCloseTo(v, 12); });
  // walked well away from where it was made, and turned, so a head left at its start would show
  expect(Math.hypot(g.bug.headPose.x, g.bug.headPose.z)).toBeGreaterThan(0.5);
  expect(Math.abs(heading(g.bug.headPose))).toBeGreaterThan(0.1);
});
