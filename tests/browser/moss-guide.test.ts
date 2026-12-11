/**
 * Real-browser unit and integration tests for MossGuide (src/moss-guide.ts): nearest-target
 * selection, smooth retargeting, near/empty fading, terrain/bark alignment, world-wrap shifting,
 * Home reset, and clean GPU disposal.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Ground } from "../../src/ground.js";
import { MOSS_PATCHES, MossGuide } from "../../src/moss-guide.js";
import { newPose } from "../../src/trail.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { standTree } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { box } from "../tree-fixtures.js";

describe("MossGuide", () => {
  test("tracks the nearest wild butterfly on floor and canopy bark, fades when close or empty, shifts, resets, and disposes", () => {
    const scene = new THREE.Scene();
    // At SCALE=4.2 a box half-width is 28 units, so placing it at x=42 puts its vertical west bark face right at x=14.
    const layout = new TreeLayout([{ i: 0, j: 0, x: 42, y: 0, z: 0, shape: standTree(box(), 4.2, 0) }]);
    const ground = new Ground(layout);
    const guide = new MossGuide(scene);
    const head = newPose();
    head.x = 0; head.z = 0; head.y = ground.surface(0, 0);

    // Shift before any target is acquired (exercises hasTarget === false branch).
    guide.shift(10, -5);
    expect(guide.mesh.visible).toBe(false);

    // Empty wild list keeps guide hidden.
    guide.update(head, [], ground, 0.1, 0.1);
    expect(guide.mesh.visible).toBe(false);
    expect(guide.visibility).toBe(0);

    // Very close target (< 1.6 units) stays invisible (exercises !mesh.visible early return).
    const closeTarget = { pos: new THREE.Vector3(0.5, ground.surface(0.5, 0) + 1, 0) };
    guide.update(head, [closeTarget], ground, 0.1, 0.2);
    expect(guide.mesh.visible).toBe(false);

    // Multiple floor wild targets: snaps to nearest, then smoothly lerps toward it when updated again.
    const farTarget = { pos: new THREE.Vector3(40, ground.surface(40, 0) + 1, 0) };
    const nearTarget = { pos: new THREE.Vector3(12, ground.surface(12, 0) + 1, 4) };
    guide.reset();
    guide.update(head, [farTarget, nearTarget], ground, 0.5, 1.0);
    expect(guide.target.x).toBeCloseTo(12, 5);
    expect(guide.target.z).toBeCloseTo(4, 5);
    expect(guide.mesh.visible).toBe(true);
    expect(guide.visibility).toBeGreaterThan(0.5);

    // Second update eases toward moved target and lays all MOSS_PATCHES matrices with finite faded alpha.
    nearTarget.pos.set(16, ground.surface(16, 4) + 1, 4);
    guide.update(head, [nearTarget, farTarget], ground, 0.2, 1.2);
    expect(guide.target.x).toBeGreaterThan(12);
    expect(guide.target.x).toBeLessThan(16);
    const fadeAttr = guide.mesh.geometry.getAttribute("aFade");
    expect(fadeAttr.count).toBe(MOSS_PATCHES);
    expect(fadeAttr.getX(0)).toBe(0);
    expect(fadeAttr.getX(Math.floor(MOSS_PATCHES / 2))).toBeGreaterThan(0.2);
    expect(fadeAttr.getX(MOSS_PATCHES - 1)).toBe(0);

    // Canopy target right beside the trunk box at x=14 aligns trailing patches onto bark (Number.isFinite(hit.gap)).
    const barkCanopy = { pos: new THREE.Vector3(14, 14, 0) };
    guide.reset();
    guide.update(head, [barkCanopy], ground, 0.5, 2.0);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    guide.mesh.getMatrixAt(MOSS_PATCHES - 2, m);
    m.decompose(p, q, s);
    expect(p.y).toBeGreaterThan(3);

    // Canopy target in open sky far from any trunk falls back cleanly to ground surface (!Number.isFinite(hit.gap)).
    const skyCanopy = { pos: new THREE.Vector3(-18, 18, -18) };
    guide.reset();
    guide.update(head, [skyCanopy], ground, 0.5, 2.5);
    guide.mesh.getMatrixAt(MOSS_PATCHES - 2, m);
    m.decompose(p, q, s);
    expect(Math.abs(p.y - ground.surface(p.x, p.z))).toBeLessThan(1);

    // Shift carries both smoothed target and every placed instance matrix by (dx, dz).
    const beforeX = guide.target.x, beforeZ = guide.target.z;
    const beforeMatX = held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length);
    const beforeMatZ = held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length);
    guide.shift(50, -30);
    expect(guide.target.x).toBeCloseTo(beforeX + 50, 5);
    expect(guide.target.z).toBeCloseTo(beforeZ - 30, 5);
    expect(held(guide.mesh.instanceMatrix.array[12], 12, guide.mesh.instanceMatrix.array.length)).toBeCloseTo(beforeMatX + 50, 4);
    expect(held(guide.mesh.instanceMatrix.array[14], 14, guide.mesh.instanceMatrix.array.length)).toBeCloseTo(beforeMatZ - 30, 4);

    // Emptying wild targets fades guide visibility back down.
    const visBefore = guide.visibility;
    guide.update(head, [], ground, 0.2, 2.7);
    expect(guide.visibility).toBeLessThan(visBefore);

    guide.dispose();
    expect(scene.getObjectByName("moss-guide")).toBeUndefined();
  });
});
