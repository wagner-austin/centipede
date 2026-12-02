/**
 * Feeler clearance against tree walls and bark meshes (src/feelers.ts clearFeeler and BARK_REACH):
 * wall-only lateral push at oblique normals and exact boundary, and 3D bark mesh push along all
 * three axes of a sloped bark face.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newBarkHit } from "../src/bark-nearest.js";
import { Body } from "../src/body.js";
import { ANTENNA_ARTICLES, ULTIMATE_ARTICLES } from "../src/dimensions.js";
import { ANTENNA_POINTS, BARK_REACH, clearBark, clearFeeler, clearWall, writeAntennae, writeUltimate } from "../src/feelers.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { SCALE, TreeLayout } from "../src/tree-layout.js";
import { GRID_RES, METRE, buildScan, newWallHit, standTree } from "../src/tree-shape.js";
import { at } from "../src/util.js";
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

    // high above the 112-unit box top so woodNearest returns Infinity and only the wall push acts
    const p = new THREE.Vector3(startX, 200, startZ);
    const expectX = startX + before.nx * (gap - before.dist);
    const expectZ = startZ + before.nz * (gap - before.dist);
    clearFeeler(wallGround, [], p, gap);
    expect(p.x).toBeCloseTo(expectX, 9);
    expect(p.z).toBeCloseTo(expectZ, 9);
    expect(clearWall(wallTrees, new THREE.Vector3(startX, 200, startZ), gap)).toBe(true);

    // outside gap (w.dist > gap): no lateral push
    const outside = new THREE.Vector3(probe.x + probe.nx * (gap + 0.5), 200, probe.z + probe.nz * (gap + 0.5));
    const outsideSaved = outside.clone();
    expect(clearWall(wallTrees, outside, gap)).toBe(false);
    expect([outside.x, outside.z]).toStrictEqual([outsideSaved.x, outsideSaved.z]);

    // exact boundary w.dist === gap: returns false and does not move
    const atEdge = new THREE.Vector3(probe.x + probe.nx * gap, 200, probe.z + probe.nz * gap);
    const exact = wallTrees.wall(atEdge.x, atEdge.z, true, hit).dist;
    const saved = atEdge.clone();
    expect(clearWall(wallTrees, atEdge, exact)).toBe(false);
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
    expect(clearBark(trees, new THREE.Vector3(wx, y0, wz), gap)).toBe(true);

    // exact boundary b.gap === gap: returns false and does not move
    const edgeP = new THREE.Vector3(wx, y0, wz);
    const exactGap = trees.woodNearest(wx, y0, wz, BARK_REACH, bark).gap;
    expect(exactGap).toBeGreaterThan(0.1);
    expect(clearBark(trees, edgeP, exactGap)).toBe(false);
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

  test("writeAntennae and writeUltimate keep posed articles clear of walls and ground", () => {
    const trees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), TREE_SCALE, 0) }]);
    const ground = new Ground(trees);
    const hit = newWallHit();
    const faceZ = trees.wall(0, HALF + 10, true, hit).z;
    // head right in front of the +z wall facing into it (-z = heading PI) so antennae reach into the wall
    const bodyHead = new Body(ground, [], { x: 0, z: faceZ + 0.5, heading: Math.PI });
    const geo = new THREE.BufferGeometry(), mat = new THREE.MeshBasicMaterial();
    const antMesh = new THREE.InstancedMesh(geo, mat, ANTENNA_ARTICLES * 2);
    const points = Array.from({ length: ANTENNA_POINTS }, () => new THREE.Vector3());
    const tips = [new THREE.Vector3(), new THREE.Vector3()];
    writeAntennae({
      mesh: antMesh, body: bodyHead, headPose: bodyHead.seg(0),
      headMat: bodyHead.segMat(0), headQuat: at(bodyHead.segQuats, 0), t: 0, v: 0, points, tips,
    });
    for (const tip of tips) expect(trees.wall(tip.x, tip.z, true, hit).dist).toBeGreaterThanOrEqual(0.01 - 1e-6);

    // body backed right against the +z wall facing away (+z = heading 0) so ultimate legs trail into the wall
    const tailLen = bodyHead.seg(0).z - bodyHead.seg(14).z;
    const bodyTail = new Body(ground, [], { x: 0, z: faceZ + Math.abs(tailLen) + 0.3, heading: 0 });
    const ultMesh = new THREE.InstancedMesh(geo, mat, ULTIMATE_ARTICLES * 2);
    writeUltimate(ultMesh, bodyTail, 0);
    const m = new THREE.Matrix4(), pos = new THREE.Vector3();
    for (let k = 0; k < ULTIMATE_ARTICLES * 2; k++) {
      ultMesh.getMatrixAt(k, m);
      pos.setFromMatrixPosition(m);
      expect(trees.wall(pos.x, pos.z, true, hit).dist).toBeGreaterThanOrEqual(0.012 - 0.16);
    }
    // also confirm ultimate legs lift over a rock directly behind the tail (kills writeUltimate clearFeeler -> ;)
    const openGround = new Ground(openTrees());
    const rockBehind = { kind: "rock" as const, x: 0, z: -Math.abs(tailLen) - 1.5, y: 0, r: 2, env: new Float32Array(8).fill(3) };
    const bodyRock = new Body(openGround, [rockBehind], ORIGIN_START);
    writeUltimate(ultMesh, bodyRock, 0);
    let maxY = -Infinity;
    for (let k = 0; k < ULTIMATE_ARTICLES * 2; k++) {
      ultMesh.getMatrixAt(k, m);
      pos.setFromMatrixPosition(m);
      maxY = Math.max(maxY, pos.y);
    }
    expect(maxY).toBeGreaterThan(2.5);
  });
});
