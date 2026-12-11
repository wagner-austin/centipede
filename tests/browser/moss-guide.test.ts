/**
 * Real-browser unit and integration tests for MossGuide (src/moss-guide.ts): continuous
 * terrain-draped textured glowing moss carpet routed from the centipede start/home position all
 * the way to the butterfly, obstacle avoidance around trunks, bark climbing for canopy targets,
 * zero per-tick recalculation, world-wrap shifting, Home reset, and clean GPU disposal.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Ground } from "../../src/ground.js";
import { MOSS_CROSS, MOSS_STEPS, MossGuide } from "../../src/moss-guide.js";
import { newPose } from "../../src/trail.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { standTree } from "../../src/tree-shape.js";
import { box } from "../tree-fixtures.js";
import { disposeGames, makeGame } from "./page.js";

describe("MossGuide", () => {
  test("drapes a continuous textured glowing moss carpet from start/home to the butterfly, steers around trunks, climbs canopy bark, shifts, resets, and disposes", () => {
    const scene = new THREE.Scene();
    // At SCALE=4.2 a box half-width is 28 units, so placing it at x=42 puts its vertical west bark face right at x=14.
    const layout = new TreeLayout([{ i: 0, j: 0, x: 42, y: 0, z: 0, shape: standTree(box(), 4.2, 0) }]);
    const ground = new Ground(layout);
    const guide = new MossGuide(scene);
    const head = newPose();
    head.x = 0; head.z = 0; head.y = ground.surface(0, 0);

    // Empty wild list keeps moss carpet hidden with zero builds.
    guide.update(head, [], ground, 0.1);
    expect(guide.mesh.visible).toBe(false);
    expect(guide.builds).toBe(0);

    // Builds ONE continuous ribbon from anchor (0, 0) all the way to the nearest wild butterfly (-14, 4).
    const farTarget = { pos: new THREE.Vector3(-45, ground.surface(-45, 0) + 1, 0) };
    const nearTarget = { pos: new THREE.Vector3(-14, ground.surface(-14, 4) + 1, 4) };
    guide.update(head, [farTarget, nearTarget], ground, 1.0);
    expect(guide.builds).toBe(1);
    expect(guide.mesh.visible).toBe(true);
    expect(guide.origin.x).toBe(0);
    expect(guide.target.x).toBeCloseTo(-14, 5);

    const pos = guide.mesh.geometry.getAttribute("position");
    const midCol = Math.floor(MOSS_CROSS / 2);
    const startX = pos.getX(midCol), startZ = pos.getZ(midCol);
    const endIdx = MOSS_STEPS * MOSS_CROSS + midCol;
    const endX = pos.getX(endIdx), endZ = pos.getZ(endIdx);
    expect(Math.hypot(startX - 0, startZ - 0)).toBeLessThan(0.05);
    expect(Math.hypot(endX - (-14), endZ - 4)).toBeLessThan(0.05);

    // Moving the centipede or butterfly does NOT recalculate or drag the anchored ground carpet.
    head.x = -6; head.z = 2; head.y = ground.surface(-6, 2);
    nearTarget.pos.set(-20, ground.surface(-20, 6) + 1, 6);
    guide.update(head, [nearTarget, farTarget], ground, 1.5);
    expect(guide.builds).toBe(1);
    expect(pos.getX(midCol)).toBe(startX);
    expect(pos.getZ(endIdx)).toBe(endZ);

    // Degenerate zero-length anchor === goal exercises the tLen <= 1e-5 fallback cleanly.
    const sameSpot = { pos: new THREE.Vector3(head.x, ground.surface(head.x, head.z) + 1, head.z) };
    guide.reset();
    guide.update(head, [sameSpot], ground, 1.8);
    expect(guide.builds).toBe(2);

    // Ground path brushing near the x=14 trunk wall pushes interior stations cleanly off the wall.
    head.x = 12; head.z = -12; head.y = ground.surface(12, -12);
    const pastWall = { pos: new THREE.Vector3(12, ground.surface(12, 12) + 1, 12) };
    guide.reset();
    guide.update(head, [pastWall], ground, 2.0);
    const midIdx = Math.floor(MOSS_STEPS / 2) * MOSS_CROSS + midCol;
    expect(pos.getX(midIdx)).toBeLessThan(13.1);

    // Canopy target beside vertical bark face at x=14 climbs onto elevated bark.
    head.x = 0; head.z = 0; head.y = ground.surface(0, 0);
    const barkCanopy = { pos: new THREE.Vector3(14, 14, 0) };
    guide.reset();
    guide.update(head, [barkCanopy], ground, 2.5);
    expect(pos.getY(endIdx)).toBeGreaterThan(3);

    // Canopy target directly over flat horizontal top face (normal=(0,1,0)) exercises the _fwd fallback branch cleanly.
    const topCanopy = { pos: new THREE.Vector3(42, 114, 0) };
    guide.reset();
    guide.update(head, [topCanopy], ground, 2.7);
    expect(pos.getY(endIdx)).toBeGreaterThan(50);

    // Canopy target in open sky far from trunks falls back cleanly to ground draping.
    const skyCanopy = { pos: new THREE.Vector3(-18, 18, -18) };
    guide.reset();
    guide.update(head, [skyCanopy], ground, 3.0);
    expect(Math.abs(pos.getY(endIdx) - ground.surface(pos.getX(endIdx), pos.getZ(endIdx)))).toBeLessThan(1);

    // Shift carries every vertex, origin, and target across a world wrap.
    const beforeV0X = pos.getX(0), beforeV0Z = pos.getZ(0);
    guide.shift(50, -30);
    expect(pos.getX(0)).toBeCloseTo(beforeV0X + 50, 4);
    expect(pos.getZ(0)).toBeCloseTo(beforeV0Z - 30, 4);
    expect(guide.origin.x).toBeCloseTo(50, 4);
    expect(guide.target.z).toBeCloseTo(-48, 4);

    // Emptying wild targets hides the carpet.
    guide.update(head, [], ground, 3.5);
    expect(guide.mesh.visible).toBe(false);

    guide.dispose();
    expect(scene.getObjectByName("moss-guide")).toBeUndefined();
  });

  test("Game builds the initial moss carpet immediately from spawn/home position and renders it cleanly in WebGL", async () => {
    const g = makeGame();
    expect(g.mossGuide.mesh.visible).toBe(true);
    expect(g.mossGuide.builds).toBe(1);
    expect(g.mossGuide.origin.x).toBeCloseTo(g.bug.headPose.x, 4);
    expect(g.mossGuide.origin.z).toBeCloseTo(g.bug.headPose.z, 4);
    g.render(0);
    g.stick.updatePosition(0, -1);
    for (let f = 0; f < 30; f++) g.tick(1 / 60);
    expect(g.mossGuide.builds).toBe(1);
    g.resetToSpawn();
    expect(g.mossGuide.builds).toBe(2);
    await disposeGames();
  });
});
