import { Feelers, FEELER_RATE, ANTENNA_REACH } from "../../src/feeler-motion.js";
/**
 * The steepest bark the gait stands on, ROOT_SLOPE_MAX, measured as docs/plans/trees.md says: walks
 * straight across a ridge of bark whose flanks rise uniformly at a slope, read through the contact
 * grid as the game reads a trunk. Measured 2026-11-28 at full walk over procedural roots: 0.55 and
 * below cross with no leg in the ground, no stretch past its limit, no belly clip and no forced step;
 * 0.6 forces one step; legs first go into the ground at 1.6. ROOT_SLOPE_MAX is held at 0.36, about
 * two-thirds of the steepest clean slope. The grid makes bark steeper than that wall, so this checks
 * that a ridge just under it is floor and is crossed cleanly walking and dashing, and that one half
 * again as steep is wall.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Centipede } from "../../src/centipede.js";
import { Ground } from "../../src/ground.js";
import { buildModel } from "../../src/model.js";
import { terrainHeight } from "../../src/terrain.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { METRE, ROOT_SLOPE_MAX, buildScan, newWallHit, standTree } from "../../src/tree-shape.js";
import { headingDrive } from "../drive-fixtures.js";
import { ridgeMesh } from "../tree-fixtures.js";

/** A cross of the walk, chosen where the soil is near level: the ridge's foot, and its soil height. */
const AT = { x: -600, z: 0 } as const, Y = terrainHeight(AT.x, AT.z);
/** The ridge's half-width at the soil, 11 units, and its length, 120 units, at scale 1. */
const HALF = 11 / METRE, LONG = 60 / METRE;

/** Ground with one ridge along x through AT, its flanks `slope` steep. */
function ridgeGround(slope: number): Ground {
  const scan = buildScan(`ridge ${slope}`, ridgeMesh(-LONG, LONG, HALF, slope, -0.01));
  return new Ground(new TreeLayout([{ i: 0, j: 0, ...AT, y: Y, shape: standTree(scan, 1, 0) }]));
}

describe("crossing a ridge of bark", () => {
  test("whose flanks are half again ROOT_SLOPE_MAX: wall, so a foot is never set on it", () => {
    const ground = ridgeGround(1.5 * ROOT_SLOPE_MAX);
    expect(ground.trees.wall(AT.x, AT.z + 2, true, newWallHit()).dist).toBeLessThan(0);
    expect(ground.trees.rise(AT.x, AT.z + 2)).toBe(0);
  });

  test.each([false, true])("whose flanks are just under ROOT_SLOPE_MAX, dashing %s, keeps every leg out of the ground and takes no forced step", dash => {
    const slope = 0.95 * ROOT_SLOPE_MAX, ground = ridgeGround(slope);
    // the soil under the walk is within a unit of level, so the flanks meet it with no step
    for (let z = -12; z <= 12; z += 1) expect(Math.abs(terrainHeight(AT.x, AT.z + z) - Y)).toBeLessThan(1);
    // over the crest the bark stands its full rise above the ridge's foot, to within half a cell of slope
    expect(ground.surface(AT.x, AT.z) - Y).toBeCloseTo(slope * 11, 0);
    expect(ground.trees.wall(AT.x, AT.z + 2, true, newWallHit()).dist).toBeGreaterThan(0);
    const bug = new Centipede(buildModel(new THREE.Scene()), ground, [], { x: AT.x, z: AT.z - 20, heading: 0 }, new Feelers(FEELER_RATE, ANTENNA_REACH));
    bug.steer.auto = false;
    bug.steer.drive = headingDrive(0, 1);
    bug.steer.dash = dash;
    for (let k = 0; k < 1200; k++) bug.update(1 / 60);
    const s = bug.stats;
    expect(bug.trail.head.z).toBeGreaterThan(AT.z + 20);
    expect([s.legInSurface, s.stretchOver, s.bellyClip, s.forcedSteps, s.nonFinite]).toStrictEqual([0, 0, 0, 0, 0]);
  });
});
