/**
 * Pure tree-clearance helpers used by chunk placement (src/chunks.ts clearsBark) and butterfly
 * flight (src/butterfly.ts keepOffWall): exact boundaries, wall-only vs all-bark checks, and
 * oblique outward normal pushes.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { WALL_BERTH, keepOffWall } from "../src/butterfly.js";
import { clearsBark } from "../src/chunks.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, newWallHit, standTree } from "../src/tree-shape.js";
import { box, ramp } from "./tree-fixtures.js";

const SCALE = 4.2, K = SCALE * METRE, HALF = 0.05 * K;

describe("clearsBark", () => {
  test("enforces >= r + margin and distinguishes wall-only from all-bark", () => {
    const hit = newWallHit();
    const wallTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), 128 / METRE, 0) }]);
    const w = wallTrees.wall(12, 0, true, hit);
    const r = 0.6, margin = 0.4;
    // exact boundary dist === r + margin
    const exactX = w.x + r + margin;
    expect(wallTrees.wall(exactX, 0, false, hit).dist).toBe(r + margin);
    expect(clearsBark(wallTrees, exactX, 0, r, margin, false, hit)).toBe(true);
    expect(clearsBark(wallTrees, exactX - 1e-4, 0, r, margin, false, hit)).toBe(false);
    // between r - margin and r + margin must be false (kills r + margin -> r - margin)
    expect(clearsBark(wallTrees, w.x + r, 0, r, margin, false, hit)).toBe(false);

    // low walkable root: wallOnly=false rejects, wallOnly=true accepts
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ramp(), SCALE, 0) }]);
    const rx = 0.02 * K - 0.1;
    expect(clearsBark(rootTrees, rx, 0, r, margin, false, hit)).toBe(false);
    expect(clearsBark(rootTrees, rx, 0, r, margin, true, hit)).toBe(true);
  });
});

describe("keepOffWall", () => {
  test("pushes out along oblique wall normals to WALL_BERTH and skips boundary or walkable roots", () => {
    const yaw = 0.6, hit = newWallHit();
    const wallTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), SCALE, yaw) }]);
    const dirX = Math.cos(yaw), dirZ = -Math.sin(yaw);
    const probe = wallTrees.wall(dirX * (HALF + 10), dirZ * (HALF + 10), true, hit);
    const sx = probe.x + probe.nx * 0.06, sz = probe.z + probe.nz * 0.06;
    const before = wallTrees.wall(sx, sz, true, hit);
    expect(before.dist).toBeGreaterThan(0.01);
    expect(before.dist).toBeLessThan(WALL_BERTH);
    expect(Math.abs(before.nx)).toBeGreaterThan(0.2);
    expect(Math.abs(before.nz)).toBeGreaterThan(0.2);

    const p = new THREE.Vector3(sx, 1, sz);
    expect(keepOffWall(wallTrees, p)).toBe(true);
    expect(p.x).toBeCloseTo(sx + before.nx * (WALL_BERTH - before.dist), 9);
    expect(p.z).toBeCloseTo(sz + before.nz * (WALL_BERTH - before.dist), 9);

    // exact boundary dist === WALL_BERTH: place atEdge so wall.dist equals WALL_BERTH to the bit
    const pow2 = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), 1 / (0.01 * METRE), 0) }]);
    const face = pow2.wall(12, 0, true, hit).x;
    const atEdge = new THREE.Vector3(face + WALL_BERTH, 1, 0);
    while (pow2.wall(atEdge.x, atEdge.z, true, hit).dist < WALL_BERTH) atEdge.x += Number.EPSILON * 8;
    expect(pow2.wall(atEdge.x, atEdge.z, true, hit).dist).toBeCloseTo(WALL_BERTH, 13);
    expect(pow2.wall(atEdge.x, atEdge.z, true, hit).dist).toBeGreaterThanOrEqual(WALL_BERTH);
    const saved = atEdge.clone();
    expect(keepOffWall(pow2, atEdge)).toBe(false);
    expect(atEdge.toArray()).toStrictEqual(saved.toArray());

    // well outside WALL_BERTH: returns false and does not move
    const far = new THREE.Vector3(face + WALL_BERTH + 0.5, 1, 0);
    const farSaved = far.clone();
    expect(keepOffWall(pow2, far)).toBe(false);
    expect(far.toArray()).toStrictEqual(farSaved.toArray());

    // low walkable root: wall(..., false) < WALL_BERTH, wall(..., true) far away -> returns false
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ramp(), SCALE, 0) }]);
    const onRoot = new THREE.Vector3(0.02 * K - 0.05, 1, 0);
    expect(rootTrees.wall(onRoot.x, onRoot.z, false, hit).dist).toBeLessThan(WALL_BERTH);
    expect(rootTrees.wall(onRoot.x, onRoot.z, true, hit).dist).toBeGreaterThan(WALL_BERTH + 5);
    const rootSaved = onRoot.clone();
    expect(keepOffWall(rootTrees, onRoot)).toBe(false);
    expect(onRoot.toArray()).toStrictEqual(rootSaved.toArray());
  });
});
