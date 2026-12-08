/**
 * Regression tests for the four top-of-tree and mid-tree climb bugs (board task 5a5b2e32):
 * 1. Surface.nearest queries woodNearest before fieldNearest so reach=Infinity high in a tree never
 *    searches the soil height field 80+ units below.
 * 2. Elevated flat branch tops (ny >= FLOOR_UP, y > terrainHeight + 6) stay in 3D bark steering and
 *    Body.findNearRocks skips ground boulders far below.
 * 3. When all 28 legs lose foothold on bark (planted === 0), Centipede.step keeps a bark rescue creep
 *    so the player can turn and back off without changing Gait.propulsion(D) === 0.
 * 4. Game.resetToSpawn cleanly returns the centipede and camera to ORIGIN_START with 28 planted legs.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { START } from "../../src/camera.js";
import { ORIGIN_START } from "../../src/start.js";
import { climbing } from "../../src/steering.js";
import { SurfaceKind, newSurfaceHit } from "../../src/surface.js";
import { terrainHeight } from "../../src/terrain.js";
import { planFromScan } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

describe("top-of-tree stability, speed, and spawn reset", () => {
  test("Surface.nearest with reach=Infinity high on a tree resolves bark cleanly without scanning soil", () => {
    const g = makeGame();
    const tree = g.world.ground.trees.trees.find(t => t.shape.scan.id === "island_tree_01");
    if (tree === undefined) throw new Error("TREE_MISSING");
    const pos = tree.shape.scan.mesh.positions, plan = { x: 0, z: 0 };
    let hx = tree.x, hy = tree.y, hz = tree.z;
    for (let i = 0; i < pos.length; i += 3) {
      const wy = tree.y + held(pos[i + 1], i + 1, pos.length) * tree.shape.k;
      if (wy > terrainHeight(tree.x, tree.z) + 80) {
        planFromScan(tree.shape, held(pos[i], i, pos.length), held(pos[i + 2], i + 2, pos.length), plan);
        hx = tree.x + plan.x;
        hy = wy;
        hz = tree.z + plan.z;
        break;
      }
    }
    const hit = g.bug.body.surface.nearest(hx, hy, hz, Infinity, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(Math.abs(hit.gap)).toBeLessThan(0.05);
  });

  test("elevated flat bark stays in 3D bark steering, ignores ground boulders, rescues 0-planted bark creep, and resetToSpawn restores spawn", () => {
    const g = makeGame();
    const rock = g.world.rocks[0];
    if (rock === undefined) throw new Error("ROCK_MISSING");
    // Place body midpoint 40 units above a ground boulder: findNearRocks skips floor obstacles far below
    const mid = g.bug.body.seg(Math.floor(g.bug.segPoses.length / 2));
    mid.x = rock.x; mid.y = terrainHeight(rock.x, rock.z) + 40; mid.z = rock.z;
    g.bug.body.findNearRocks();
    expect(g.bug.body.nearRocks).toHaveLength(0);
    g.bug.body.refreshPoses();

    // Climb the real sapling ahead of ORIGIN_START until well above ELEVATED_BARK (y > terrainHeight + 7)
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));
    for (let k = 0; k < 200; k++) {
      g.tick(1 / 60);
      g.render(1 / 60);
      const h = g.bug.trail.head;
      if (climbing(h) && h.y > terrainHeight(h.x, h.z) + 7) break;
    }
    const head = g.bug.trail.head;
    expect(head.kind).toBe(SurfaceKind.Bark);
    expect(head.y).toBeGreaterThan(terrainHeight(head.x, head.z) + 7);

    // Simulate a flat branch top high in the tree (ny = 0.95 >= FLOOR_UP so climbing(head) is false)
    // with all 28 legs unplanted (Gait.propulsion === 0): step still engages 3D bark steering and rescue creep
    head.nx = 0; head.ny = 0.95; head.nz = Math.sqrt(1 - 0.95 * 0.95);
    expect(climbing(head)).toBe(false);
    for (const leg of g.bug.gait.legs) leg.step = { kind: "swinging", start: leg.p, end: leg.p + 10 };
    expect(g.bug.plantedCount()).toBe(0);
    expect(g.bug.gait.propulsion(0.6)).toBe(0);
    const before = new THREE.Vector3(head.x, head.y, head.z);
    g.bug.update(1 / 60);
    expect(g.bug.steer.bark).toBe(g.bug.trail);
    expect(before.distanceTo(new THREE.Vector3(head.x, head.y, head.z))).toBeGreaterThan(0);

    // resetToSpawn cleanly restores ORIGIN_START, camera view, and all 28 planted legs
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }));
    g.cam.setView(1.2, 0.7, 15);
    g.resetToSpawn();
    expect(g.bug.trail.head.x).toBeCloseTo(ORIGIN_START.x, 3);
    expect(g.bug.trail.head.z).toBeCloseTo(ORIGIN_START.z, 3);
    expect(g.bug.plantedCount()).toBe(g.bug.gait.legs.length);
    expect(g.cam.az).toBeCloseTo(START.az + ORIGIN_START.heading, 6);
    expect(g.cam.el).toBeCloseTo(START.el, 6);
    expect(g.cam.dist).toBeCloseTo(START.dist, 6);
  });

  test("when a hard constraint pushes the head backward, Centipede.step holds position without writing backward trail points", () => {
    const g = makeGame();
    const h = g.bug.trail.head;
    // Place a low rock whose clearance ring overlaps ahead of the head (clear of the raised antenna sockets) so constrain pushes np behind h
    g.world.rocks.push({ kind: "rock", x: h.x, z: h.z + 0.3, y: h.y, r: 0.5, env: new Float32Array(8).fill(0.01) });
    g.bug.body.findNearRocks();
    g.bug.steer.auto = false;
    g.bug.steer.v = 3;
    g.bug.steer.drive = { x: 0, y: -1, mag: 1, up: { x: 0, y: 1, z: 0 }, ahead: { x: 0, y: 0, z: 1 } };
    const beforeX = h.x, beforeZ = h.z;
    g.bug.update(1 / 60);
    expect(g.bug.trail.head.x).toBe(beforeX);
    expect(g.bug.trail.head.z).toBe(beforeZ);
  });
});
