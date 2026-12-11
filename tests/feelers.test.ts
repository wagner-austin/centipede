/**
 * Feeler clearance against real three-dimensional bark and posed bone-chain articles.
 * Ports the procedural fixtures under upheld claims 7b3b170b, 3297a2eb, b7c15efa and 0609c199.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newBarkHit } from "../src/bark-nearest.js";
import { Body } from "../src/body.js";
import { ANTENNA_ARTICLES, SEGMENTS, ULTIMATE_ARTICLES } from "../src/dimensions.js";
import { restOnBark } from "../src/feeler-bark.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../src/feeler-motion.js";
import { ANTENNA_POINTS, CLEAR_MARGIN, settleFeelers, ultimateLength, ultimateRadius, writeAntennae, writeUltimate } from "../src/feelers.js";
import { Ground } from "../src/ground.js";
import { rockClears, type Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, buildScan, newWallHit, standTree } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { drawn } from "./browser/feeler-measure.js";
import { box, openTrees, ramp, ridgeMesh } from "./tree-fixtures.js";

const TREE_SCALE = 4.2, K = TREE_SCALE * METRE, HALF = 0.05 * K;

/** Settle the real chain in its body's head and tail frames before drawing it. */
function settled(body: Body): Feelers {
  const feelers = new Feelers(FEELER_RATE, ANTENNA_REACH), tail = SEGMENTS - 1;
  settleFeelers(feelers, {
    head: body.seg(0), headQuat: held(body.segQuats[0], 0, body.segQuats.length),
    tailQuat: held(body.segQuats[tail], tail, body.segQuats.length), v: 0,
  }, body, body.segMat(0));
  return feelers;
}

// Whole-tube reach and boundary behavior live in feeler-bark.test.ts; the removed procedural
// BARK_REACH constant has no contract in the bone-chain implementation.
describe("feeler clearance", () => {
  test("projects off oblique faces and leaves boundary, clear roots and air above the tree untouched", () => {
    // rotated box so wall outward normal has non-zero nx and nz
    const yaw = 0.6;
    const wallTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(box(), TREE_SCALE, yaw) }]);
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

    // At an actual side face, the exposed normal has both lateral components.
    const p = new THREE.Vector3(startX, 20, startZ);
    const expectX = startX + before.nx * (gap - before.dist);
    const expectZ = startZ + before.nz * (gap - before.dist);
    expect(restOnBark(wallTrees, p, gap)).toBe(true);
    expect(p.x).toBeCloseTo(expectX, 9);
    expect(p.z).toBeCloseTo(expectZ, 9);
    expect(p.y).toBeCloseTo(20, 9);
    const above = new THREE.Vector3(startX, 200, startZ);
    expect(restOnBark(wallTrees, above, gap)).toBe(false);
    expect(above.toArray()).toStrictEqual([startX, 200, startZ]);

    // outside gap (w.dist > gap): no lateral push
    const outside = new THREE.Vector3(probe.x + probe.nx * (gap + 0.5), 20, probe.z + probe.nz * (gap + 0.5));
    const outsideSaved = outside.clone();
    expect(restOnBark(wallTrees, outside, gap)).toBe(false);
    expect([outside.x, outside.z]).toStrictEqual([outsideSaved.x, outsideSaved.z]);

    // exact boundary w.dist === gap: returns false and does not move
    const atEdge = new THREE.Vector3(probe.x + probe.nx * gap, 20, probe.z + probe.nz * gap);
    const exact = wallTrees.woodNearest(atEdge.x, atEdge.y, atEdge.z, Infinity, null, newBarkHit()).gap;
    const saved = atEdge.clone();
    expect(restOnBark(wallTrees, atEdge, exact)).toBe(false);
    expect([atEdge.x, atEdge.z]).toStrictEqual([saved.x, saved.z]);

    // low walkable root: wall(..., false) is < gap while upright back wall is far past gap -> no lateral push
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ramp(), TREE_SCALE, 0) }]);
    const rx = 0.02 * K - 0.1, rz = 0;
    expect(rootTrees.wall(rx, rz, false, hit).dist).toBeLessThan(gap);
    expect(rootTrees.wall(rx, rz, true, hit).dist).toBeGreaterThan(gap + 5);
    const onRoot = new THREE.Vector3(rx, 10, rz);
    expect(restOnBark(rootTrees, onRoot, gap)).toBe(false);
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
    const b = trees.woodNearest(wx, y0, wz, Infinity, null, bark);
    // perpendicular gap to a sloped flank is gap / sqrt(1 + 0.35^2) < gap, with all 3 normal parts non-zero
    expect(b.gap).toBeGreaterThan(0.1);
    expect(b.gap).toBeLessThan(gap);
    expect(Math.abs(b.nx)).toBeGreaterThan(0.1);
    expect(Math.abs(b.ny)).toBeGreaterThan(0.5);
    expect(Math.abs(b.nz)).toBeGreaterThan(0.1);

    const out = gap - b.gap;
    const expectPos = new THREE.Vector3(wx + b.nx * out, y0 + b.ny * out, wz + b.nz * out);
    const p = new THREE.Vector3(wx, y0, wz);
    expect(restOnBark(trees, p, gap)).toBe(true);
    expect(p.x).toBeCloseTo(expectPos.x, 9);
    expect(p.y).toBeCloseTo(expectPos.y, 9);
    expect(p.z).toBeCloseTo(expectPos.z, 9);
    expect(restOnBark(trees, new THREE.Vector3(wx, y0, wz), gap)).toBe(true);

    // exact boundary b.gap === gap: returns false and does not move
    const edgeP = new THREE.Vector3(wx, y0, wz);
    const exactGap = trees.woodNearest(wx, y0, wz, Infinity, null, bark).gap;
    expect(exactGap).toBeGreaterThan(0.1);
    expect(restOnBark(trees, edgeP, exactGap)).toBe(false);
    expect(edgeP.toArray()).toStrictEqual([wx, y0, wz]);

    // well above bark (b.gap > gap) and open ground (b.gap === Infinity): no bark push
    const high = new THREE.Vector3(wx, y0 + 2, wz);
    const highBefore = high.clone();
    expect(restOnBark(trees, high, gap)).toBe(false);
    expect(high.toArray()).toStrictEqual(highBefore.toArray());

    const openP = new THREE.Vector3(0, 5, 0);
    expect(restOnBark(openTrees(), openP, gap)).toBe(false);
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
    writeAntennae(antMesh, bodyHead.segMat(0), bodyHead, settled(bodyHead), { points, tips });
    expect(antMesh.count).toBe(ANTENNA_ARTICLES * 2);
    for (const tip of tips) expect(trees.woodGap(tip.x, tip.y, tip.z), `antenna tip ${tip.toArray()}`).toBeGreaterThanOrEqual(0.01 - 1e-6);

    // body backed right against the +z wall facing away (+z = heading 0) so ultimate legs trail into the wall
    const tailLen = bodyHead.seg(0).z - bodyHead.seg(14).z;
    const bodyTail = new Body(ground, [], { x: 0, z: faceZ + Math.abs(tailLen) + 0.3, heading: 0 });
    const ultMesh = new THREE.InstancedMesh(geo, mat, ULTIMATE_ARTICLES * 2);
    writeUltimate(ultMesh, bodyTail, settled(bodyTail));
    expect(ultMesh.count).toBe(ULTIMATE_ARTICLES * 2);
    const m = new THREE.Matrix4(), pos = new THREE.Vector3();
    for (let k = 0; k < ULTIMATE_ARTICLES * 2; k++) {
      ultMesh.getMatrixAt(k, m);
      pos.setFromMatrixPosition(m);
      expect(trees.woodGap(pos.x, pos.y, pos.z), `ultimate article ${k}: ${pos.toArray()}`).toBeGreaterThanOrEqual(0.012 - 0.16);
    }
    // The same boulder obstructs the ordinary pose, then every drawn tube clears it.
    const openGround = new Ground(openTrees());
    const rocks: Obstacle[] = [];
    const bodyRock = new Body(openGround, rocks, ORIGIN_START), tail = bodyRock.seg(SEGMENTS - 1);
    const rockBehind: Obstacle = { kind: "rock", x: tail.x, z: tail.z - 2 - 0.25, y: 0, r: 2, env: new Float32Array(8).fill(3) };
    expect(Math.hypot(tail.x - rockBehind.x, tail.z - rockBehind.z) - rockBehind.r).toBeCloseTo(0.25, 12);
    // Claim 1b0ba2a3: the fixed sockets must start outside the boulder. Read their actual
    // positions from the unobstructed articles, including the tail frame's rotation and offset.
    writeUltimate(ultMesh, bodyRock, settled(bodyRock));
    for (const k of [0, ULTIMATE_ARTICLES]) {
      ultMesh.getMatrixAt(k, m);
      pos.setFromMatrixPosition(m);
      expect(Math.hypot(pos.x - rockBehind.x, pos.z - rockBehind.z) - rockBehind.r).toBeGreaterThan(ultimateRadius(0) + CLEAR_MARGIN);
    }
    const unobstructed = Array.from({ length: ULTIMATE_ARTICLES * 2 }, (_, k) => drawn(ultMesh, k));
    expect(unobstructed.some((a, k) => {
      const gap = ultimateRadius(k % ULTIMATE_ARTICLES) + CLEAR_MARGIN;
      return !rockClears(rockBehind, a.start, a.dir, a.end.distanceTo(a.start), gap, gap);
    })).toBe(true);
    rocks.push(rockBehind);
    writeUltimate(ultMesh, bodyRock, settled(bodyRock));
    expect(ultMesh.count).toBe(ULTIMATE_ARTICLES * 2);
    // Claim 162762ce: physical contact may turn around a tall rock rather than over it.
    // The 1e-6 allowance covers only reconstruction of the exported Float32 matrices.
    const axis = new THREE.Vector3();
    for (let k = 0; k < ULTIMATE_ARTICLES * 2; k++) {
      const a = drawn(ultMesh, k), article = k % ULTIMATE_ARTICLES;
      const len = a.end.distanceTo(a.start), radius = ultimateRadius(article), gap = radius + CLEAR_MARGIN - 1e-6;
      expect(len).toBeCloseTo(ultimateLength(article), 5);
      ultMesh.getMatrixAt(k, m);
      for (const column of [0, 2]) expect(axis.setFromMatrixColumn(m, column).length()).toBeCloseTo(radius, 7);
      expect(rockClears(rockBehind, a.start, a.dir, len, gap, gap), `ultimate article ${k}`).toBe(true);
    }
  });

  test("treats antenna sockets inside tree wood as an unliftable miss without false clear curls", () => {
    const insideTrees = new TreeLayout([{ i: 0, j: 0, x: 300, y: 0, z: 300, shape: standTree(box(), TREE_SCALE, 0) }]);
    const bodyInWood = new Body(new Ground(insideTrees), [], ORIGIN_START);
    expect(insideTrees.insideWood(300, 10, 300, 0)).toBe(true);
    const feelers = new Feelers(FEELER_RATE, ANTENNA_REACH), tail = SEGMENTS - 1;
    settleFeelers(feelers, {
      head: bodyInWood.seg(0), headQuat: held(bodyInWood.segQuats[0], 0, bodyInWood.segQuats.length),
      tailQuat: held(bodyInWood.segQuats[tail], tail, bodyInWood.segQuats.length), v: 0,
    }, bodyInWood, new THREE.Matrix4().makeTranslation(300, 10, 300));
    expect(feelers.antennae.every(c => c.lift === null)).toBe(true);
  });
});
