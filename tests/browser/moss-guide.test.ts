/**
 * Real-browser unit and integration tests for MossGuide (src/moss-guide.ts): one static
 * world-anchored path built once per tracked wild butterfly (never recalculated every tick),
 * proximity reveal uniform updates, boulder/bark placement, retargeting only when the tracked
 * butterfly leaves, world-wrap shifting, Home reset, and clean GPU disposal.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Ground } from "../../src/ground.js";
import { MOSS_PATCHES, MOSS_REVEAL_FAR, MOSS_REVEAL_NEAR, MossGuide } from "../../src/moss-guide.js";
import { newPose } from "../../src/trail.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { standTree } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { box } from "../tree-fixtures.js";

describe("MossGuide", () => {
  test("builds one ground/bark-anchored path per target butterfly without per-tick recalculation, reveals via head proximity, shifts, resets, and disposes", () => {
    const scene = new THREE.Scene();
    // At SCALE=4.2 a box half-width is 28 units, so placing it at x=42 puts its vertical west bark face right at x=14.
    const layout = new TreeLayout([{ i: 0, j: 0, x: 42, y: 0, z: 0, shape: standTree(box(), 4.2, 0) }]);
    const ground = new Ground(layout);
    const guide = new MossGuide(scene);
    const head = newPose();
    head.x = 0; head.z = 0; head.y = ground.surface(0, 0);

    expect(MOSS_REVEAL_FAR).toBeGreaterThan(MOSS_REVEAL_NEAR);

    // Empty wild list keeps guide hidden with zero builds.
    guide.update(head, [], ground, 0.1);
    expect(guide.mesh.visible).toBe(false);
    expect(guide.builds).toBe(0);

    // Picks nearest wild target and builds ONE static world-space path.
    const farTarget = { pos: new THREE.Vector3(-45, ground.surface(-45, 0) + 1, 0) };
    const nearTarget = { pos: new THREE.Vector3(-12, ground.surface(-12, 4) + 1, 4) };
    guide.update(head, [farTarget, nearTarget], ground, 1.0);
    expect(guide.builds).toBe(1);
    expect(guide.mesh.visible).toBe(true);
    expect(guide.target.x).toBeCloseTo(-12, 5);
    expect(guide.mesh.count).toBeGreaterThanOrEqual(8);
    expect(guide.mesh.count).toBeLessThanOrEqual(MOSS_PATCHES);

    // Snapshot placed ground patch coordinates; moving the centipede head updates only uHeadPos and NEVER rebuilds or drags the path.
    const mat0X = held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length);
    const mat0Z = held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length);
    head.x = -5; head.z = 2; head.y = ground.surface(-5, 2);
    nearTarget.pos.set(-18, ground.surface(-18, 6) + 1, 6);
    guide.update(head, [nearTarget, farTarget], ground, 1.5);
    expect(guide.builds).toBe(1);
    expect(guide.headUniform.x).toBe(-5);
    expect(guide.headUniform.z).toBe(2);
    expect(held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length)).toBe(mat0X);
    expect(held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length)).toBe(mat0Z);

    // Once the tracked butterfly is caught (removed from wild), one fresh path is laid to the next wild butterfly.
    guide.update(head, [farTarget], ground, 2.0);
    expect(guide.builds).toBe(2);
    expect(guide.target.x).toBeCloseTo(-45, 5);

    // Floor path crossing a bark/boulder face (heading +X across the x=14 west face) anchors onto the solid surface (!canopy + insideWood).
    head.x = 0; head.z = 0; head.y = ground.surface(0, 0);
    const behindWall = { pos: new THREE.Vector3(16, ground.surface(16, 0) + 1, 0) };
    guide.reset();
    guide.update(head, [behindWall], ground, 2.2);
    expect(guide.builds).toBe(3);

    // Canopy target right beside the vertical bark face at x=14 climbs onto elevated bark (canopy + Number.isFinite(hit.gap)).
    const barkCanopy = { pos: new THREE.Vector3(14, 14, 0) };
    guide.reset();
    guide.update(head, [barkCanopy], ground, 2.5);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    guide.mesh.getMatrixAt(guide.mesh.count - 2, m);
    m.decompose(p, q, s);
    expect(p.y).toBeGreaterThan(3);

    // Canopy target in open sky far from any trunk falls back cleanly to ground surface (!Number.isFinite(hit.gap)).
    const skyCanopy = { pos: new THREE.Vector3(-18, 18, -18) };
    guide.reset();
    guide.update(head, [skyCanopy], ground, 3.0);
    guide.mesh.getMatrixAt(guide.mesh.count - 2, m);
    m.decompose(p, q, s);
    expect(Math.abs(p.y - ground.surface(p.x, p.z))).toBeLessThan(1);

    // Shift carries target, head uniform, and every placed instance matrix by (dx, dz).
    const beforeX = guide.target.x, beforeZ = guide.target.z;
    const beforeMatX = held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length);
    const beforeMatZ = held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length);
    guide.shift(50, -30);
    expect(guide.target.x).toBeCloseTo(beforeX + 50, 5);
    expect(guide.target.z).toBeCloseTo(beforeZ - 30, 5);
    expect(guide.headUniform.x).toBeCloseTo(50, 5);
    expect(guide.headUniform.z).toBeCloseTo(-30, 5);
    expect(held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length)).toBeCloseTo(beforeMatX + 50, 4);
    expect(held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length)).toBeCloseTo(beforeMatZ - 30, 4);

    // Emptying wild list after tracking hides the path cleanly.
    guide.update(head, [], ground, 3.5);
    expect(guide.mesh.visible).toBe(false);

    guide.dispose();
    expect(scene.getObjectByName("moss-guide")).toBeUndefined();
  });
});
