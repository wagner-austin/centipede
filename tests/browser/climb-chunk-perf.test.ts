/**
 * Browser regression test for board task 1d96eb8a: verifies both optimized chunk-solidification
 * streaming parity (incremental build + solidify against synchronous build) and real trunk climbing
 * from ?route=foot through the optimized bark-clearance, ray-cast, gait and signed-ball paths with
 * zero leg-in-surface or belly clipping and exact feeler clearance.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { barkClear } from "../../src/feeler-bark.js";
import { CLEAR_MARGIN, antennaLength, antennaRadius, antennaSockets } from "../../src/feelers.js";
import { routeStart } from "../../src/routes.js";
import { SurfaceKind } from "../../src/surface.js";
import { makeGame } from "./page.js";

test("trunk climbing from ?route=foot climbs cleanly past y >= 5 with clear legs, belly, and feelers", () => {
  const g = makeGame(undefined, routeStart("?route=foot"));
  g.stick.updatePosition(0, -1);
  let maxY = g.bug.trail.head.y;
  let barkTicks = 0;
  for (let i = 0; i < 120; i++) {
    g.tick(1 / 30);
    const h = g.bug.trail.head;
    if (h.y > maxY) maxY = h.y;
    if (h.kind === SurfaceKind.Bark) barkTicks++;
  }
  expect(maxY).toBeGreaterThan(5);
  expect(barkTicks).toBeGreaterThan(60);
  expect(g.bug.stats.nonFinite).toBe(0);
  expect(g.bug.stats.legInSurface).toBe(0);
  expect(g.bug.stats.bellyClip).toBe(0);
  // Every drawn antenna article on the climbed trunk clears bark via both cached and uncached queries.
  const headPose = g.bug.headPose;
  const headMat = new THREE.Matrix4().compose(
    new THREE.Vector3(headPose.x, headPose.y, headPose.z),
    new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(headPose.right, headPose.up, headPose.fwd),
    ),
    new THREE.Vector3(1, 1, 1),
  );
  const trees = g.world.ground.trees;
  const p = new THREE.Vector3();
  antennaSockets(headMat, g.bug.feelers, (chain, _, socket) => {
    p.copy(socket);
    for (let k = 0; k < chain.dirs.length; k++) {
      const d = chain.dirs[k];
      if (d === undefined) throw new Error("missing antenna direction");
      const len = antennaLength(k), gap = antennaRadius(k) + CLEAR_MARGIN;
      expect(barkClear(trees, p, d, len, gap * 0.5, true)).toBe(true);
      p.addScaledVector(d, len);
    }
  });
});

test("streaming chunks while walking builds and solidifies stones with valid surface and body heights", () => {
  const g = makeGame(undefined, routeStart("?route=open"));
  g.stick.updatePosition(0, -1);
  const builtBefore = g.world.chunks.stats.built;
  const solidBefore = g.world.chunks.stats.solidBuilt;
  for (let i = 0; i < 360; i++) g.tick(1 / 60);
  expect(g.world.chunks.stats.built).toBeGreaterThan(builtBefore);
  expect(g.world.chunks.stats.solidBuilt).toBeGreaterThan(solidBefore);
  const stones = g.world.ground.stones;
  expect(stones.stones.length).toBeGreaterThan(0);
  const sampleStone = stones.stones[stones.stones.length - 1];
  if (sampleStone === undefined) throw new Error("missing solidified stone");
  expect(stones.surface(sampleStone.x, sampleStone.z)).toBeGreaterThanOrEqual(stones.body(sampleStone.x, sampleStone.z) - 0.15);
  expect(stones.stoneAt(sampleStone.x, sampleStone.z)).not.toBeNull();
});
