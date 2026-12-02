/**
 * Feeler clearance against tree walls and bark meshes (src/feelers.ts clearFeeler and BARK_REACH):
 * wall-only lateral push at oblique normals and exact boundary, and 3D bark mesh push along all
 * three axes of a sloped bark face.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newBarkHit } from "../src/bark-nearest.js";
import { BARK_REACH, clearFeeler } from "../src/feelers.js";
import { Ground } from "../src/ground.js";
import { SCALE, TreeLayout } from "../src/tree-layout.js";
import { GRID_RES, METRE, buildScan, newWallHit, standTree } from "../src/tree-shape.js";
import { box, openTrees, ramp, ridgeMesh } from "./tree-fixtures.js";

const TREE_SCALE = 4.2, K = TREE_SCALE * METRE, HALF = 0.05 * K;

describe("clearFeeler", () => {
  test("sets BARK_REACH to the widest contact grid cell", () => {
    expect(BARK_REACH).toBeCloseTo(GRID_RES * SCALE.hi * METRE, 12);
  });

  test("slides points out of walls at oblique normals and leaves boundary or walkable bark laterally untouched", () => {
    // rotated box so wall outward normal has non-zero nx and nz
    const yaw = 0.6;
    const wallTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), TREE_SCALE, yaw) }]);
    const wallGround = new Ground(wallTrees);
    const hit = newWallHit(), gap = 0.4;

    // probe well outside the rotated +x face to read the exact wall edge and outward normal
    const dirX = Math.cos(yaw), dirZ = -Math.sin(yaw);
    const probe = wallTrees.wall(dirX * (HALF + 10), dirZ * (HALF + 10), true, hit);
    const startX = probe.x + probe.nx * 0.15, startZ = probe.z + probe.nz * 0.15;
    const before = wallTrees.wall(startX, startZ, true, hit);
    expect(before.dist).toBeGreaterThan(0.05);
    expect(before.dist).toBeLessThan(gap);
    expect(Math.abs(before.nx)).toBeGreaterThan(0.2);
    expect(Math.abs(before.nz)).toBeGreaterThan(0.2);

    const p = new THREE.Vector3(startX, 10, startZ);
    const expectX = startX + before.nx * (gap - before.dist);
    const expectZ = startZ + before.nz * (gap - before.dist);
    clearFeeler(wallGround, [], p, gap);
    expect(p.x).toBeCloseTo(expectX, 9);
    expect(p.z).toBeCloseTo(expectZ, 9);

    // exact boundary w.dist === gap (high above box top so woodNearest does not fire): no lateral move
    const atEdge = new THREE.Vector3(probe.x + probe.nx * gap, 200, probe.z + probe.nz * gap);
    const exact = wallTrees.wall(atEdge.x, atEdge.z, true, hit).dist;
    const saved = atEdge.clone();
    clearFeeler(wallGround, [], atEdge, exact);
    expect([atEdge.x, atEdge.z]).toStrictEqual([saved.x, saved.z]);

    // low walkable root: wall(..., false) is < gap while upright back wall is far past gap -> no lateral push
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ramp(), TREE_SCALE, 0) }]);
    const rootGround = new Ground(rootTrees);
    const rx = 0.02 * K - 0.1, rz = 0;
    expect(rootTrees.wall(rx, rz, false, hit).dist).toBeLessThan(gap);
    expect(rootTrees.wall(rx, rz, true, hit).dist).toBeGreaterThan(gap + 5);
    const onRoot = new THREE.Vector3(rx, 10, rz);
    clearFeeler(rootGround, [], onRoot, gap);
    expect([onRoot.x, onRoot.z]).toStrictEqual([rx, rz]);
  });

  test("pushes points out of bark meshes along all three normal axes when closer than gap, and skips when clear", () => {
    // rotated walkable ridge (slope 0.35 < ROOT_SLOPE_MAX) so its end walls are far away while
    // woodNearest hits a tilted flank with non-zero nx, ny, nz
    const yaw = 0.5;
    const ridge = buildScan("ridge", ridgeMesh(-0.08, 0.08, 0.04, 0.35, -0.01));
    const trees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ridge, TREE_SCALE, yaw) }]);
    const ground = new Ground(trees);
    const hit = newWallHit(), bark = newBarkHit();

    // point on the +z flank in scan frame, rotated into world frame, lifted just to surface + gap
    const gap = 0.5;
    const lx = 0, lz = 0.02 * K;
    const wx = lx * Math.cos(yaw) + lz * Math.sin(yaw);
    const wz = -lx * Math.sin(yaw) + lz * Math.cos(yaw);
    expect(trees.wall(wx, wz, true, hit).dist).toBeGreaterThan(gap + 5);
    const y0 = ground.surface(wx, wz) + gap;
    const b = trees.woodNearest(wx, y0, wz, BARK_REACH, bark);
    // perpendicular gap to a sloped flank is gap / sqrt(1 + 0.35^2) < gap, with all 3 normal parts non-zero
    expect(b.gap).toBeGreaterThan(0.1);
    expect(b.gap).toBeLessThan(gap);
    expect(Math.abs(b.nx)).toBeGreaterThan(0.1);
    expect(Math.abs(b.ny)).toBeGreaterThan(0.5);
    expect(Math.abs(b.nz)).toBeGreaterThan(0.1);

    const out = gap - b.gap;
    const expectPos = new THREE.Vector3(wx + b.nx * out, y0 + b.ny * out, wz + b.nz * out);
    const p = new THREE.Vector3(wx, y0, wz);
    clearFeeler(ground, [], p, gap);
    expect(p.x).toBeCloseTo(expectPos.x, 9);
    expect(p.y).toBeCloseTo(expectPos.y, 9);
    expect(p.z).toBeCloseTo(expectPos.z, 9);

    // exact boundary b.gap === gap (above surface + b.gap so surface does not move p.y): no bark push
    const edgeP = new THREE.Vector3(wx, y0, wz);
    const exactGap = trees.woodNearest(wx, y0, wz, BARK_REACH, bark).gap;
    expect(exactGap).toBeGreaterThan(0.1);
    clearFeeler(ground, [], edgeP, exactGap);
    expect(edgeP.toArray()).toStrictEqual([wx, y0, wz]);

    // well above bark (b.gap > gap) and open ground (b.gap === Infinity): no bark push
    const high = new THREE.Vector3(wx, y0 + 2, wz);
    const highBefore = high.clone();
    clearFeeler(ground, [], high, gap);
    expect(high.toArray()).toStrictEqual(highBefore.toArray());

    const openP = new THREE.Vector3(0, 5, 0);
    clearFeeler(new Ground(openTrees()), [], openP, gap);
    expect(openP.toArray()).toStrictEqual([0, 5, 0]);
  });
});
