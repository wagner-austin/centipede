/**
 * Frame-invariant measurement (src/measure.ts): leg-in-surface tolerance for femur and tibia,
 * minimum body clearance to boulders, and minimum body clearance to tree walls (ignoring low
 * walkable roots).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../src/body.js";
import type { Leg } from "../src/gait.js";
import { BUG_SCALE } from "../src/dimensions.js";
import { Ground } from "../src/ground.js";
import { measure } from "../src/measure.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { newStats } from "../src/stats.js";
import { newContact } from "../src/surface.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, newWallHit, standTree } from "../src/tree-shape.js";
import { box, openTrees, ramp } from "./tree-fixtures.js";

const SCALE = 4.2, K = SCALE * METRE;

/** Build one stance leg with explicit hip, knee, ankle and foot positions. */
function makeLeg(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3, foot: THREE.Vector3): Leg {
  return {
    i: 0, side: 1, p: 0, step: { kind: "planted", cycle: 0 },
    foot, contact: newContact(), lift: foot.clone(), knee, hip, ankle,
  };
}

describe("measure", () => {
  test("holds the -0.005 surface tolerance separately on femur and tibia samples", () => {
    const ground = new Ground(openTrees());
    const body = new Body(ground, [], ORIGIN_START);
    const x = 0, z = 0, s = ground.surface(x, z);
    // femur points sit at surface + 0.001 (above -0.005, below +0.005); tibia stays high
    const femurNear = makeLeg(
      new THREE.Vector3(x, s + 0.001, z),
      new THREE.Vector3(x, s + 0.001, z),
      new THREE.Vector3(x, s + 0.5, z),
      new THREE.Vector3(x, s, z),
    );
    const st1 = newStats();
    measure(st1, body, [femurNear], null);
    expect(st1.legInSurface).toBe(0);

    // tibia points sit at surface + 0.001; femur stays high
    const tibiaNear = makeLeg(
      new THREE.Vector3(x, s + 0.5, z),
      new THREE.Vector3(x, s + 0.001, z),
      new THREE.Vector3(x, s + 0.001, z),
      new THREE.Vector3(x, s, z),
    );
    const st2 = newStats();
    measure(st2, body, [tibiaNear], null);
    expect(st2.legInSurface).toBe(0);

    // below surface - 0.005 counts as inside surface
    const deep = makeLeg(
      new THREE.Vector3(x, s - 0.02, z),
      new THREE.Vector3(x, s - 0.02, z),
      new THREE.Vector3(x, s + 0.5, z),
      new THREE.Vector3(x, s, z),
    );
    const st3 = newStats();
    measure(st3, body, [deep], null);
    expect(st3.legInSurface).toBe(1);
  });

  test("records exact minBodyRock and wall-only minBodyWall across every segment", () => {
    // a low walkable root right near the origin and a wall trunk farther out
    const rootTree = { i: 0, j: 0, x: 2 - 0.02 * K, y: 0, z: 0, shape: standTree(ramp(), SCALE, 0) };
    const wallTree = { i: 0, j: 0, x: 40, y: 0, z: 0, shape: standTree(box(), SCALE, 0) };
    const ground = new Ground(new TreeLayout([rootTree, wallTree]));
    const rock: Obstacle = { kind: "rock", x: 3, z: -2, y: 0, r: 1.2, env: new Float32Array(8).fill(1) };
    const body = new Body(ground, [rock], ORIGIN_START);
    const stats = newStats();
    measure(stats, body, [], null);

    let expectedRock = Infinity, expectedWall = Infinity, expectedBark = Infinity;
    const hit = newWallHit();
    for (const p of body.segPoses) {
      expectedRock = Math.min(expectedRock, Math.hypot(p.x - rock.x, p.z - rock.z) - rock.r - 0.28 * BUG_SCALE);
      expectedWall = Math.min(expectedWall, ground.trees.wall(p.x, p.z, true, hit).dist);
      expectedBark = Math.min(expectedBark, ground.trees.wall(p.x, p.z, false, hit).dist);
    }
    expect(expectedBark).toBeLessThan(expectedWall);
    expect(stats.minBodyRock).toBeCloseTo(expectedRock, 12);
    expect(stats.minBodyWall).toBeCloseTo(expectedWall, 12);
  });
});
