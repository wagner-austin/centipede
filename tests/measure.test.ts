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
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, newWallHit, standTree } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { box, openTrees, ramp } from "./tree-fixtures.js";

const SCALE = 4.2, K = SCALE * METRE;

/** Build one stance leg with explicit hip, knee, ankle and foot positions. */
function makeLeg(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3, foot: THREE.Vector3): Leg {
  return {
    i: 0, side: 1, p: 0, step: { kind: "planted", cycle: 0 },
    foot, contact: newContact(), lift: foot.clone(), knee, hip, ankle, bend: new THREE.Vector3(),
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

  test("its least gaps to the rocks are the plain formula's over every rock, to the bit, most of them never measured", () => {
    // 200 rocks scattered 60 about a body at the origin, as a world's are about a walk. A foot's gap to
    // a rock is its distance from the rock's middle less the rock's radius, and a segment's that less
    // 0.28 of the body's scale; the least is taken over every rock, worked here with no rock skipped
    const rng = seededRandom(17);
    const rocks: Obstacle[] = Array.from({ length: 200 }, () => ({ kind: "rock", x: 120 * rng() - 60, z: 120 * rng() - 60, y: -5, r: 0.2 + 1.5 * rng(), env: new Float32Array(8).fill(0.3) }));
    const body = new Body(new Ground(openTrees()), rocks, ORIGIN_START);
    const feet: readonly (readonly [number, number])[] = [[0.4, 0.3], [-0.5, -1.2], [30, -20], [-44.5, 12.25]];
    const legs = feet.map(([x, z]) => {
      const s = body.ground.surface(x, z);
      return makeLeg(new THREE.Vector3(x, s + 0.3, z), new THREE.Vector3(x, s + 0.5, z), new THREE.Vector3(x, s + 0.2, z), new THREE.Vector3(x, s, z));
    });
    const stats = newStats();
    measure(stats, body, legs, null);
    let foot = Infinity, seg = Infinity;
    for (const [x, z] of feet) for (const r of rocks) foot = Math.min(foot, Math.hypot(x - r.x, z - r.z) - r.r);
    for (const p of body.segPoses) for (const r of rocks) seg = Math.min(seg, Math.hypot(p.x - r.x, p.z - r.z) - r.r - 0.28 * BUG_SCALE);
    expect(stats.minFootRock).toBe(foot);
    expect(stats.minBodyRock).toBe(seg);
    // the rocks lie well below every knee, so none holds one
    expect(stats.kneeInRock).toBe(0);
    // and the case is one the skipping meets: most rocks stand farther along x alone than the least gap
    const [x0] = held(feet[0], 0, feet.length);
    expect(rocks.filter(r => Math.abs(x0 - r.x) - r.r > foot).length).toBeGreaterThan(150);
  });

  test("a knee in a rock every foot stands far from is counted, though the rock moves no foot's least gap", () => {
    // the first rock stands 0.2 from the one foot at x 10; the second, 9 off that foot along x, holds
    // the leg's knee at its middle under a top 5 over the soil, and is not passed for its feet's sake
    const s0 = terrainHeight(0, 0);
    const rocks: Obstacle[] = [
      { kind: "rock", x: 10.5, z: 0, y: -5, r: 0.3, env: new Float32Array(8).fill(0.3) },
      { kind: "rock", x: 0, z: 0, y: s0, r: 1, env: new Float32Array(8).fill(5) },
    ];
    const body = new Body(new Ground(openTrees()), rocks, ORIGIN_START);
    const leg = makeLeg(new THREE.Vector3(0, s0 + 0.6, 0), new THREE.Vector3(0, s0 + 0.5, 0), new THREE.Vector3(5, s0 + 0.2, 0), new THREE.Vector3(10, body.ground.surface(10, 0), 0));
    const stats = newStats();
    measure(stats, body, [leg], null);
    expect(stats.kneeInRock).toBe(1);
    expect(stats.minFootRock).toBeCloseTo(0.2, 12);
  });

  test("a foot that is not a number leaves its least gap not a number, as the plain formula does", () => {
    const rock: Obstacle = { kind: "rock", x: 3, z: -2, y: -5, r: 1.2, env: new Float32Array(8).fill(0.3) };
    const body = new Body(new Ground(openTrees()), [rock], ORIGIN_START);
    const s = body.ground.surface(0, 0);
    const leg = makeLeg(new THREE.Vector3(0, s + 0.3, 0), new THREE.Vector3(0, s + 0.5, 0), new THREE.Vector3(0, s + 0.2, 0), new THREE.Vector3(Number.NaN, s, 0));
    const stats = newStats();
    measure(stats, body, [leg], null);
    expect(stats.nonFinite).toBe(1);
    expect(stats.minFootRock).toBeNaN();
  });
});
