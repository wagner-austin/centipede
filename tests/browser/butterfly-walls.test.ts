/**
 * Butterfly and flock wall avoidance (src/butterfly.ts, src/flock.ts) in a lightweight 2D-canvas
 * browser harness (no WebGL): wild roam goals, ground rest spots, per-frame keepClear, and flock
 * spawning near walls and walkable roots.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Butterfly, Flight, WALL_BERTH, keepOffWood, type PlateClaims } from "../../src/butterfly.js";
import { ChunkField } from "../../src/chunks.js";
import { Flock, SPAWN_FAR, SPAWN_START_NEAR, type FlockHost } from "../../src/flock.js";
import { Ground } from "../../src/ground.js";
import { newSkyState } from "../../src/sky-cycle.js";
import { SPECIES, type SpeciesId } from "../../src/species.js";
import { ORIGIN_START } from "../../src/start.js";
import { CLEARANCE } from "../../src/steering.js";
import type { CollectionStore } from "../../src/store.js";
import { newPose } from "../../src/trail.js";
import { TreeField } from "../../src/tree-field.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { METRE, buildScan, newWallHit, standTree } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import type { World } from "../../src/world.js";
import { seededRandom } from "../../src/world/random.js";
import { box, boxMesh, mergeMeshes, ramp } from "../tree-fixtures.js";

const SCALE = 4.2, K = SCALE * METRE, HALF = 0.05 * K;

/** Minimal host far from the butterfly so wary/catch triggers never interfere. */
function makeHost(hx: number, hz: number): FlockHost {
  const seg = newPose();
  seg.x = hx; seg.z = hz;
  return {
    headPose: seg,
    segPoses: [seg],
    antennaPoints: [],
    trail: { head: { x: hx, z: hz }, heading: 0 },
    body: {
      plateMats: [new THREE.Matrix4()],
      plateQuats: [new THREE.Quaternion()],
    },
  };
}

/** Real World backed by the given TreeLayout with zero chunks built (no tufts, no rocks). */
function makeWorld(scene: THREE.Scene, layout: TreeLayout): World {
  const ground = new Ground(layout);
  const rocks: World["rocks"] = [];
  const chunks = new ChunkField(scene, rocks, CLEARANCE, new THREE.Texture(), 0, ground, ORIGIN_START);
  const trees = new TreeField(scene, layout, new Map());
  return {
    sun: new THREE.DirectionalLight(),
    hemi: new THREE.HemisphereLight(),
    sky: newSkyState(),
    rocks, chunks, trees, ground,
    barkLoaded: Promise.resolve(null),
    disposeBark: (): void => undefined,
    place: () => undefined,
    resetEnvironment: () => undefined,
  };
}

const noClaims: PlateClaims = { plateTaken: () => false };
const memStore = (): CollectionStore => ({
  load: () => null,
  save: (_c: Record<SpeciesId, number>) => undefined,
});

describe("butterfly wall clearance", () => {
  test("keeps wild roam goals, ground rest spots and flight positions WALL_BERTH off walls at the right height", () => {
    const scene = new THREE.Scene(), hit = newWallHit();
    const layout = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), SCALE, 0) }]);
    const world = makeWorld(scene, layout);
    const faceX = layout.wall(HALF + 10, 0, true, hit).x;
    const home = new THREE.Vector3(faceX + 0.3, 0, 0);
    const host = makeHost(faceX + 50, 0);
    const b = new Butterfly(scene, host, world, held(SPECIES[0], 0, SPECIES.length), home, 7, noClaims);

    // cycle many roam goals right next to the wall: every goal stays >= WALL_BERTH off wall and in [0.5, 2.7] above surface
    let minAbove = Infinity, maxAbove = -Infinity, pushed = 0;
    for (let k = 0; k < 40; k++) {
      b.state = Flight.Roam;
      b.timer = 10;
      b.goalTimer = 0;
      b.update(0.01);
      const w = layout.wall(b.goal.x, b.goal.z, true, hit);
      expect(w.dist).toBeGreaterThanOrEqual(WALL_BERTH - 1e-6);
      if (w.dist < WALL_BERTH + 1e-4) pushed++;
      const above = b.goal.y - world.ground.surface(b.goal.x, b.goal.z);
      minAbove = Math.min(minAbove, above);
      maxAbove = Math.max(maxAbove, above);
    }
    expect(pushed).toBeGreaterThan(0);
    expect(minAbove).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(maxAbove).toBeGreaterThan(2.0);
    expect(maxAbove).toBeLessThanOrEqual(2.7 + 1e-9);

    // cycle many ground rests (no tufts built): every restSpot stays near home, >= WALL_BERTH off wall, at surface + 0.02
    let restPushed = 0, maxRestZ = 0;
    for (let k = 0; k < 40; k++) {
      b.state = Flight.Roam;
      b.timer = 0;
      b.goalTimer = 10;
      b.update(0.01);
      expect(b.state).toBe(Flight.RestLand);
      expect(Math.hypot(b.restSpot.x - home.x, b.restSpot.z - home.z)).toBeLessThanOrEqual(2 + WALL_BERTH + 1e-6);
      const w = layout.wall(b.restSpot.x, b.restSpot.z, true, hit);
      expect(w.dist).toBeGreaterThanOrEqual(WALL_BERTH - 1e-6);
      if (w.dist < WALL_BERTH + 1e-4) restPushed++;
      maxRestZ = Math.max(maxRestZ, Math.abs(b.restSpot.z));
      expect(b.restSpot.y).toBeCloseTo(world.ground.surface(b.restSpot.x, b.restSpot.z) + 0.02, 9);
    }
    expect(restPushed).toBeGreaterThan(0);
    // restSpot.set(x, 0, z) actually moves restSpot off z = 0 round home
    expect(maxRestZ).toBeGreaterThan(0.5);

    // keepClear slides a flying butterfly placed inside the wall out to >= WALL_BERTH
    b.state = Flight.Roam;
    b.timer = 10;
    b.goalTimer = 10;
    b.pos.set(faceX - 0.5, 1, 0);
    b.vel.set(0, 0, 0);
    b.update(1 / 60);
    expect(layout.wall(b.pos.x, b.pos.z, true, hit).dist).toBeGreaterThanOrEqual(WALL_BERTH - 1e-6);
    b.dispose();

    // keepOffWood: false in open air, pushes outside WALL_BERTH near elevated bark, false deep inside solid (> woodReach from faces)
    const openPt = new THREE.Vector3(faceX + 20, 30, 0);
    expect(keepOffWood(layout, openPt)).toBe(false);
    const nearBark = new THREE.Vector3(HALF + 0.04, 30, 0);
    expect(keepOffWood(layout, nearBark)).toBe(true);
    expect(layout.woodGap(nearBark.x, nearBark.y, nearBark.z)).toBeGreaterThanOrEqual(WALL_BERTH - 1e-4);
    const wideBox = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(buildScan("wide", boxMesh(-0.2, 0.2, -0.01, 0.4, -0.2, 0.2)), SCALE, 0) }]);
    const deepInBox = new THREE.Vector3(0, 100, 0);
    expect(keepOffWood(wideBox, deepInBox)).toBe(false);
  });
});

describe("flock wall spawning", () => {
  test("refuses spawns inside 0.6 of a wall, allows exact 0.6 and allows walkable roots", () => {
    const hit = newWallHit();

    // 1) Head centered inside a wide wall box (HALF = 112 > SPAWN_FAR = 78): all 12 tries fall inside wall -> null
    const wallScene = new THREE.Scene();
    const insideWall = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), SCALE * 4, 0) }]);
    const blockedFlock = new Flock(wallScene, makeHost(0, 0), makeWorld(wallScene, insideWall), memStore(), () => undefined, 41);
    expect(blockedFlock.wild.length).toBe(0);
    expect(blockedFlock.spawn(true)).toBeNull();

    // 1b) Narrow stem + wide overhanging canopy slab above CONTACT_CAP so spawnInTree hits wall/wood and returns null, falling back to floor
    const canopyScan = buildScan("canopy", mergeMeshes(
      boxMesh(-0.02, 0.02, -0.01, 0.08, -0.02, 0.02),
      boxMesh(-0.5, 0.5, 0.08, 0.4, -0.5, 0.5),
    ));
    const canopyLayout = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(canopyScan, 2, 0) }]);
    const canopyScene = new THREE.Scene();
    const canopyFlock = new Flock(canopyScene, makeHost(0, 0), makeWorld(canopyScene, canopyLayout), memStore(), () => undefined, 41);
    expect(canopyFlock.wild.length).toBeGreaterThan(0);

    // 2) Exact boundary dist === 0.6 for the very first spawn(true) draw of seed 99 (host placed so draw lands at (0, 0))
    const probeRng = seededRandom(99);
    const a0 = probeRng() * Math.PI * 2, d0 = SPAWN_START_NEAR + probeRng() * (SPAWN_FAR - SPAWN_START_NEAR);
    const dx = Math.sin(a0) * d0, dz = Math.cos(a0) * d0;
    const hx = -dx, hz = -dz;
    const sx = hx + dx, sz = hz + dz;
    const thin = buildScan("thin", boxMesh(-0.005, 0.005, -0.01, 0.2, -0.05, 0.05));
    const shape = standTree(thin, 64 / METRE, 0);
    const face0 = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape }]).wall(-2, 0, true, hit).x;
    let tx = sx + 0.6 - face0;
    let exactLayout = new TreeLayout([{ i: 0, j: 0, x: tx, y: 0, z: sz, shape }]);
    while (exactLayout.wall(sx, sz, true, hit).dist < 0.6) {
      tx += Number.EPSILON;
      exactLayout = new TreeLayout([{ i: 0, j: 0, x: tx, y: 0, z: sz, shape }]);
    }
    expect(exactLayout.wall(sx, sz, true, hit).dist).toBe(0.6);
    const edgeScene = new THREE.Scene();
    const edgeFlock = new Flock(edgeScene, makeHost(hx, hz), makeWorld(edgeScene, exactLayout), memStore(), () => undefined, 99);
    // first wild butterfly spawned at (sx, sz) because dist === 0.6 is NOT < 0.6
    expect(edgeFlock.wild.length).toBeGreaterThan(0);
    expect(held(edgeFlock.wild[0], 0, edgeFlock.wild.length).home.x).toBeCloseTo(sx, 9);
    expect(held(edgeFlock.wild[0], 0, edgeFlock.wild.length).home.z).toBeCloseTo(sz, 9);

    // 3) Low walkable root right under (sx, sz): wall(..., false).dist < 0.6, wall(..., true).dist > 5 -> accepted
    const rootLayout = new TreeLayout([{ i: 0, j: 0, x: sx - 0.02 * K + 0.1, y: 0, z: sz, shape: standTree(ramp(), SCALE, 0) }]);
    expect(rootLayout.wall(sx, sz, false, hit).dist).toBeLessThan(0.6);
    expect(rootLayout.wall(sx, sz, true, hit).dist).toBeGreaterThan(5);
    const rootScene = new THREE.Scene();
    const rootFlock = new Flock(rootScene, makeHost(hx, hz), makeWorld(rootScene, rootLayout), memStore(), () => undefined, 99);
    expect(rootFlock.wild.length).toBeGreaterThan(0);
    expect(held(rootFlock.wild[0], 0, rootFlock.wild.length).home.x).toBeCloseTo(sx, 9);
    expect(held(rootFlock.wild[0], 0, rootFlock.wild.length).home.z).toBeCloseTo(sz, 9);
  });
});
