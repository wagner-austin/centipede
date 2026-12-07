/**
 * Unit tests for dynamic canopy leaves (src/tree-leaves.ts) and their integration with Ground,
 * Surface, Body, Trail, Gait, and TreeField (board task 2fa1ca90, docs/plans/trees.md Stage three).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../src/body.js";
import { isBoulderId, placeBoulders } from "../src/boulders.js";
import { Gait } from "../src/gait.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { Surface, SurfaceKind, holdContact, isClimbSurface, newCastHit, newContact, newSurfaceHit, type SurfaceHit } from "../src/surface.js";
import { WORLD_SIZE, terrainHeight } from "../src/terrain.js";
import { Trail, type PathSurface } from "../src/trail.js";
import { TreeField } from "../src/tree-field.js";
import { placeTrees, type PlacedTree } from "../src/tree-layout.js";
import {
  LEAF_BEND_PER_LOAD,
  LEAF_HALF_WIDTH,
  LEAF_LENGTH,
  LEAF_MAX_BEND,
  LEAF_OMEGA,
  LEAVES_PER_TREE,
  LeafField,
  buildTreeLeafMesh,
  buildTreeLeaves,
  leafBladeGeometry,
  leafFrame,
  leafHalfWidthAt,
  leafNormal,
  leafPointNear,
  leafWidthProfile,
  newLeafCastHit,
  newLeafHit,
  writeLeafMatrix,
  type LeafFrame,
  type TreeLeaf,
} from "../src/tree-leaves.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { WORLD_SEED, worldTreeLayout } from "../src/world.js";

/** Build a tiny synthetic scan whose every vertex faces downward (0 upward crown candidates). */
function downwardScanTree(): PlacedTree {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0]);
  const normals = new Float32Array([0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]);
  const uvs = new Float32Array((positions.length / 3) * 2);
  const scan = buildScan("downward_test", { positions, normals, uvs, indices });
  return { i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(scan, 1, 0) };
}

let cachedFlatTopTree: PlacedTree | null = null;
/** Build a synthetic tree whose upper shoulder has straight-up normals (radial <= 0.5 branch). */
function flatTopScanTree(): PlacedTree {
  if (cachedFlatTopTree !== null) return cachedFlatTopTree;
  const positions = new Float32Array([
    -1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1,
    -0.1, 2, -0.1, 0.1, 2, -0.1, 0.1, 2, 0.1, -0.1, 2, 0.1,
    0, 2.3, 0,
  ]);
  const normals = new Float32Array([
    0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    0, 1, 0,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    4, 5, 8, 5, 6, 8, 6, 7, 8, 7, 4, 8,
  ]);
  const uvs = new Float32Array((positions.length / 3) * 2);
  const scan = buildScan("flat_top_test", { positions, normals, uvs, indices });
  cachedFlatTopTree = { i: 1, j: 1, x: 10, y: 0, z: 10, shape: standTree(scan, 1, 0) };
  return cachedFlatTopTree;
}

describe("canopy leaf geometry, frame, and placement", () => {
  test("leafWidthProfile matches stem petiole width, mid-blade fullness, and zero tip", () => {
    expect(leafWidthProfile(-0.5)).toBeCloseTo(0.12, 6);
    expect(leafWidthProfile(0)).toBeCloseTo(0.12, 6);
    expect(leafWidthProfile(0.05)).toBeGreaterThanOrEqual(0.12);
    expect(leafWidthProfile(0.45)).toBeGreaterThan(0.9);
    expect(leafWidthProfile(1)).toBe(0);
    expect(leafWidthProfile(1.5)).toBe(0);
  });

  test("buildTreeLeaves attaches 40 sunlit crown leaves per tree, 0 on boulders, and 0 when no upward vertices exist", () => {
    const trees = placeTrees(WORLD_SEED, ORIGIN_START);
    const boulders = placeBoulders(WORLD_SEED, ORIGIN_START, trees);
    const all = [...trees, ...boulders];
    const field = new LeafField(all);

    for (const t of trees) {
      const list = field.byTree.get(t);
      if (list === undefined) throw new Error(`missing leaves for tree ${t.i},${t.j}`);
      expect(list.length).toBe(LEAVES_PER_TREE);
      for (const leaf of list) {
        expect(leaf.length).toBeGreaterThanOrEqual(LEAF_LENGTH.lo);
        expect(leaf.length).toBeLessThanOrEqual(LEAF_LENGTH.hi);
        expect(leaf.halfWidth).toBeGreaterThanOrEqual(LEAF_HALF_WIDTH.lo);
        expect(leaf.halfWidth).toBeLessThanOrEqual(LEAF_HALF_WIDTH.hi);
        // Orthonormal basis with upward normal so positive angle bends tip downward
        expect(leaf.uy).toBeGreaterThan(0.9);
        expect(Math.hypot(leaf.fx, leaf.fy, leaf.fz)).toBeCloseTo(1, 12);
        expect(Math.hypot(leaf.rx, leaf.ry, leaf.rz)).toBeCloseTo(1, 12);
        expect(Math.hypot(leaf.ux, leaf.uy, leaf.uz)).toBeCloseTo(1, 12);
        expect(leaf.fx * leaf.ux + leaf.fy * leaf.uy + leaf.fz * leaf.uz).toBeCloseTo(0, 12);
        expect(leaf.rx * leaf.ux + leaf.ry * leaf.uy + leaf.rz * leaf.uz).toBeCloseTo(0, 12);
      }
    }
    for (const b of boulders) {
      expect(isBoulderId(b.shape.scan.id)).toBe(true);
      expect(field.byTree.get(b)).toBeUndefined();
    }
    expect(buildTreeLeaves(downwardScanTree(), 0)).toStrictEqual([]);
    expect(buildTreeLeaves(flatTopScanTree(), 0).length).toBe(LEAVES_PER_TREE);
  });

  test("writeLeafMatrix transforms leafBladeGeometry identically to leafPointNear at rest and bent", () => {
    const trees = placeTrees(WORLD_SEED, ORIGIN_START);
    const field = new LeafField(trees.slice(0, 1));
    const leaf = field.leaves[0];
    if (leaf === undefined) throw new Error("expected at least one leaf");
    const geo = leafBladeGeometry();
    const pos = geo.getAttribute("position");
    const mat = new THREE.Matrix4();
    const treePos = new THREE.Vector3(leaf.tree.x, leaf.tree.y, leaf.tree.z);
    const vWorld = new THREE.Vector3(), vQuery = new THREE.Vector3();

    for (const angle of [0, 0.16, LEAF_MAX_BEND]) {
      leaf.angle = angle;
      writeLeafMatrix(leaf, mat);
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i);
        vWorld.set(lx, ly, lz).applyMatrix4(mat).add(treePos);
        const u = lx * leaf.length;
        const v = lz * leaf.halfWidth;
        leafPointNear(leaf, u, v, vWorld.x, vWorld.z, vQuery);
        expect(vWorld.distanceTo(vQuery)).toBeLessThan(1e-6);
      }
    }
    geo.dispose();
  });

  test("buildTreeLeafMesh writes per-leaf matrices and colors into an InstancedMesh", () => {
    const trees = placeTrees(WORLD_SEED, ORIGIN_START);
    const tree = trees[0];
    if (tree === undefined) throw new Error("no tree");
    const field = new LeafField([tree]);
    const list = field.byTree.get(tree);
    if (list === undefined) throw new Error("no leaves");
    const geo = leafBladeGeometry();
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    const mesh = buildTreeLeafMesh(tree, list, geo, mat);
    expect(mesh.count).toBe(LEAVES_PER_TREE);
    expect(mesh.userData["component"]).toBe("leaves");
    expect(mesh.instanceColor).not.toBeNull();
    mesh.dispose();
    geo.dispose();
    mat.dispose();
  });
});

describe("canopy leaf dynamics: bend, lever arm, settling, recovery, and frame-rate invariance", () => {
  function singleLeafField(): { field: LeafField; leaf: TreeLeaf } {
    const field = new LeafField([flatTopScanTree()]);
    const leaf = field.leaves[0];
    if (leaf === undefined) throw new Error("missing leaf");
    return { field, leaf };
  }

  test("bend grows monotonically with lever arm u, caps at LEAF_MAX_BEND, settles, recovers, and resets cleanly", () => {
    const { field, leaf } = singleLeafField();
    expect(field.step(1 / 60)).toBe(false);
    expect(field.activeCount).toBe(0);
    // Zero or negative contribution is ignored
    field.addLoad(leaf, 0, leaf.length * 0.5);
    field.addLoad(leaf, 1, 0);
    expect(field.activeCount).toBe(0);

    // Step with dt <= 0 does nothing even when active
    field.addLoad(leaf, 1, leaf.length * 0.25);
    expect(field.activeCount).toBe(1);
    expect(field.step(0)).toBe(false);

    // Near stem (u = 0.25 L) settles to ~0.25 * LEAF_BEND_PER_LOAD
    for (let i = 0; i < 120; i++) {
      field.addLoad(leaf, 1, leaf.length * 0.25);
      expect(field.step(1 / 60)).toBe(true);
      field.clearMoved();
    }
    const stemAngle = leaf.angle;
    expect(stemAngle).toBeCloseTo(0.25 * LEAF_BEND_PER_LOAD, 4);

    // Near tip (u = 0.9 L) settles strictly deeper than near stem
    for (let i = 0; i < 120; i++) {
      field.addLoad(leaf, 1, leaf.length * 0.9);
      field.step(1 / 60);
    }
    const tipAngle = leaf.angle;
    expect(tipAngle).toBeGreaterThan(stemAngle * 3);
    expect(tipAngle).toBeCloseTo(0.9 * LEAF_BEND_PER_LOAD, 4);

    // Heavy load caps smoothly at LEAF_MAX_BEND
    for (let i = 0; i < 120; i++) {
      field.addLoad(leaf, 5, leaf.length);
      field.step(1 / 60);
    }
    expect(leaf.angle).toBeCloseTo(LEAF_MAX_BEND, 4);
    expect(leaf.angle).toBeLessThanOrEqual(LEAF_MAX_BEND + 1e-9);

    // Tip world Y drops strictly below rest tip Y when bent
    const restY = leaf.stemY + leaf.fy * leaf.length;
    const bentTip = leafPointNear(leaf, leaf.length, 0, leaf.stemX, leaf.stemZ, new THREE.Vector3());
    expect(bentTip.y).toBeLessThan(restY - 2);

    // Unloading recovers monotonically to exact 0 and leaves activeCount === 0
    let prev = leaf.angle;
    for (let i = 0; i < 180; i++) {
      field.step(1 / 60);
      expect(leaf.angle).toBeLessThanOrEqual(prev + 1e-12);
      prev = leaf.angle;
    }
    expect(leaf.angle).toBe(0);
    expect(leaf.vel).toBe(0);
    expect(field.activeCount).toBe(0);

    // Reset returns an active bent leaf immediately to rest
    field.addLoad(leaf, 1, leaf.length);
    field.step(0.1);
    expect(leaf.angle).toBeGreaterThan(0);
    field.reset();
    expect(leaf.angle).toBe(0);
    expect(leaf.vel).toBe(0);
    expect(leaf.meshDirty).toBe(true);
    expect(field.activeCount).toBe(0);
  });

  test("exact analytical critically damped spring is frame-rate invariant across 1/30, 1/60, and 1/120 s", () => {
    const run = (dt: number): { loaded: number; midRecover: number } => {
      const { field, leaf } = singleLeafField();
      const loadSteps = Math.round(0.4 / dt);
      for (let i = 0; i < loadSteps; i++) {
        field.addLoad(leaf, 1, leaf.length * 0.75);
        field.step(dt);
      }
      const loaded = leaf.angle;
      const recoverSteps = Math.round(0.3 / dt);
      for (let i = 0; i < recoverSteps; i++) field.step(dt);
      return { loaded, midRecover: leaf.angle };
    };
    const r30 = run(1 / 30);
    const r60 = run(1 / 60);
    const r120 = run(1 / 120);
    expect(Math.abs(r30.loaded - r60.loaded)).toBeLessThan(1e-9);
    expect(Math.abs(r120.loaded - r60.loaded)).toBeLessThan(1e-9);
    expect(Math.abs(r30.midRecover - r60.midRecover)).toBeLessThan(1e-9);
    expect(Math.abs(r120.midRecover - r60.midRecover)).toBeLessThan(1e-9);
    expect(LEAF_OMEGA).toBe(10);
  });
});

describe("canopy leaf contact, raycast, Surface integration, and TreeField sync", () => {
  test("LeafField.nearest and LeafField.cast handle top/underside hits, misses, parallel rays, wrap twins, and empty/non-finite queries", () => {
    const empty = new LeafField([]);
    expect(empty.near(0, 0)).toStrictEqual([]);
    expect(empty.mayHoldLeaf(0, 0, 0, 5)).toBe(false);
    expect(empty.nearest(0, 0, 0, 5, newLeafHit()).leaf).toBeNull();
    expect(empty.cast(new THREE.Ray(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0)), 10, newLeafCastHit()).leaf).toBeNull();

    const field = new LeafField([flatTopScanTree()]);
    const leaf = field.leaves[0];
    if (leaf === undefined) throw new Error("no leaf");
    expect(field.near(NaN, 0)).toStrictEqual([]);
    expect(field.mayHoldLeaf(leaf.stemX, -500, leaf.stemZ, 1)).toBe(false);
    expect(field.mayHoldLeaf(leaf.stemX, leaf.stemY, leaf.stemZ, 2)).toBe(true);

    // Bend leaf and verify top & underside nearest + cast
    leaf.angle = 0.2;
    const f: LeafFrame = leafFrame(leaf, { fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0 });
    const mid = leafPointNear(leaf, leaf.length * 0.5, 0.25, leaf.stemX, leaf.stemZ, new THREE.Vector3());
    const hit = newLeafHit();
    // Above top side (side = +1)
    field.nearest(mid.x + f.ux * 0.4, mid.y + f.uy * 0.4, mid.z + f.uz * 0.4, 2, hit);
    expect(hit.leaf).not.toBeNull();
    expect(hit.gap).toBeLessThanOrEqual(0.4 + 1e-6);

    // Below underside (h < 0) does not snap onto the leaf blade
    const isolated = new LeafField([flatTopScanTree()]);
    const one = isolated.leaves[0];
    if (one === undefined) throw new Error("no leaf");
    const oneF = leafFrame(one, { fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0 });
    const tip = leafPointNear(one, one.length * 0.9, 0, one.stemX, one.stemZ, new THREE.Vector3());
    const hitUnder = isolated.nearest(tip.x - oneF.ux * 0.15, tip.y - oneF.uy * 0.15, tip.z - oneF.uz * 0.15, 0.5, newLeafHit());
    expect(hitUnder.leaf).not.toBe(one);
    const nOut = { nx: 0, ny: 0, nz: 0 };
    leafNormal(one, nOut);
    expect(nOut.ny).toBeGreaterThan(0.9);

    // Misses: far vertical dy, far radial distance, beyond reach
    expect(isolated.nearest(tip.x, tip.y + 500, tip.z, 1, newLeafHit()).leaf).toBeNull();
    expect(isolated.nearest(tip.x + 100, tip.y, tip.z + 100, 1, newLeafHit()).leaf).toBeNull();
    expect(isolated.nearest(tip.x + oneF.ux * 3, tip.y + oneF.uy * 3, tip.z + oneF.uz * 3, 0.1, newLeafHit()).leaf).toBeNull();

    // Ray cast: top hit, upward ray ignored, wrap-twin hit, parallel miss, out-of-range u/v misses, far miss
    const castHit = newLeafCastHit();
    const downRay = new THREE.Ray(new THREE.Vector3(tip.x + oneF.ux * 0.5, tip.y + oneF.uy * 0.5, tip.z + oneF.uz * 0.5), new THREE.Vector3(-oneF.ux, -oneF.uy, -oneF.uz));
    isolated.cast(downRay, 2, castHit);
    expect(castHit.leaf).not.toBeNull();
    expect(castHit.t).toBeCloseTo(0.5, 5);

    const upRay = new THREE.Ray(new THREE.Vector3(tip.x - oneF.ux * 0.5, tip.y - oneF.uy * 0.5, tip.z - oneF.uz * 0.5), new THREE.Vector3(oneF.ux, oneF.uy, oneF.uz));
    expect(isolated.cast(upRay, 2, newLeafCastHit()).leaf).toBeNull();

    // Parallel ray misses
    const parallelRay = new THREE.Ray(new THREE.Vector3(tip.x + oneF.ux * 0.5, tip.y + oneF.uy * 0.5, tip.z + oneF.uz * 0.5), new THREE.Vector3(oneF.fx, oneF.fy, oneF.fz));
    expect(isolated.cast(parallelRay, 2, newLeafCastHit()).leaf).toBeNull();

    // Ray pointing away (t < 0), ray beyond u > L, ray beyond |v| > halfWidth, ray far from leaf
    const awayRay = new THREE.Ray(new THREE.Vector3(tip.x + oneF.ux * 0.5, tip.y + oneF.uy * 0.5, tip.z + oneF.uz * 0.5), new THREE.Vector3(oneF.ux, oneF.uy, oneF.uz));
    expect(isolated.cast(awayRay, 2, newLeafCastHit()).leaf).toBeNull();
    const pastTip = leafPointNear(one, one.length + 1, 0, one.stemX, one.stemZ, new THREE.Vector3());
    const pastURay = new THREE.Ray(new THREE.Vector3(pastTip.x + oneF.ux * 0.5, pastTip.y + oneF.uy * 0.5, pastTip.z + oneF.uz * 0.5), new THREE.Vector3(-oneF.ux, -oneF.uy, -oneF.uz));
    expect(isolated.cast(pastURay, 2, newLeafCastHit()).leaf).toBeNull();
    const pastW = leafPointNear(one, one.length * 0.5, leafHalfWidthAt(one, one.length * 0.5) + 2, one.stemX, one.stemZ, new THREE.Vector3());
    const pastVRay = new THREE.Ray(new THREE.Vector3(pastW.x + oneF.ux * 0.5, pastW.y + oneF.uy * 0.5, pastW.z + oneF.uz * 0.5), new THREE.Vector3(-oneF.ux, -oneF.uy, -oneF.uz));
    expect(isolated.cast(pastVRay, 2, newLeafCastHit()).leaf).not.toBe(one);
    const farRay = new THREE.Ray(new THREE.Vector3(tip.x + 200, tip.y + 200, tip.z), new THREE.Vector3(0, -1, 0));
    expect(isolated.cast(farRay, 2, newLeafCastHit()).leaf).toBeNull();

    // allowEdgeClamp = false skips queries behind stem (u < 0), past tip (u > length), or past side margin (|v| > maxW)
    const behindStem = leafPointNear(one, -0.5, 0, one.stemX, one.stemZ, new THREE.Vector3());
    const pastEnd = leafPointNear(one, one.length + 0.5, 0, one.stemX, one.stemZ, new THREE.Vector3());
    const pastSide = leafPointNear(one, one.length * 0.5, leafHalfWidthAt(one, one.length * 0.5) + 0.5, one.stemX, one.stemZ, new THREE.Vector3());
    const overBlade = leafPointNear(one, one.length * 0.5, 0, one.stemX, one.stemZ, new THREE.Vector3());
    expect(isolated.nearest(behindStem.x + oneF.ux * 0.2, behindStem.y + oneF.uy * 0.2, behindStem.z + oneF.uz * 0.2, 2, newLeafHit(), false).leaf).not.toBe(one);
    expect(isolated.nearest(pastEnd.x + oneF.ux * 0.2, pastEnd.y + oneF.uy * 0.2, pastEnd.z + oneF.uz * 0.2, 2, newLeafHit(), false).leaf).not.toBe(one);
    expect(isolated.nearest(pastSide.x + oneF.ux * 0.2, pastSide.y + oneF.uy * 0.2, pastSide.z + oneF.uz * 0.2, 2, newLeafHit(), false).leaf).not.toBe(one);
    expect(isolated.nearest(overBlade.x + oneF.ux * 0.2, overBlade.y + oneF.uy * 0.2, overBlade.z + oneF.uz * 0.2, 2, newLeafHit(), false).leaf).not.toBeNull();

    // Wrap-around twin query finds the same leaf shifted by +WORLD_SIZE
    const wrapRay = new THREE.Ray(new THREE.Vector3(tip.x + WORLD_SIZE + oneF.ux * 0.5, tip.y + oneF.uy * 0.5, tip.z + oneF.uz * 0.5), new THREE.Vector3(-oneF.ux, -oneF.uy, -oneF.uz));
    const wrapHit = isolated.cast(wrapRay, 2, newLeafCastHit());
    expect(wrapHit.leaf).not.toBeNull();
    expect(wrapHit.x).toBeCloseTo(tip.x + WORLD_SIZE, 5);
  });

  test("Surface.nearest, Surface.cast, Body, Trail, Gait, and TreeField integrate SurfaceKind.Leaf end-to-end", () => {
    expect(isClimbSurface(SurfaceKind.Leaf)).toBe(true);
    const layout = worldTreeLayout();
    const leaves = new LeafField(layout.trees);
    const ground = new Ground(layout, leaves);
    const surface = new Surface(ground);

    // Find an unoverlapped canopy leaf blade point clear of bark
    const probeHit = newLeafHit();
    const leaf = leaves.leaves.find(lf => {
      const p = leafPointNear(lf, lf.length * 0.65, 0, lf.stemX, lf.stemZ, new THREE.Vector3());
      if (layout.woodGap(p.x, p.y, p.z) <= 2) return false;
      leaves.nearest(p.x + lf.ux * 0.25, p.y + lf.uy * 0.25, p.z + lf.uz * 0.25, 2, probeHit);
      return probeHit.leaf === lf;
    });
    if (leaf === undefined) throw new Error("expected an exposed canopy leaf");
    const pt = leafPointNear(leaf, leaf.length * 0.65, 0, leaf.stemX, leaf.stemZ, new THREE.Vector3());

    // Surface.nearest returns SurfaceKind.Leaf with leaf-local coords
    const nearHit = surface.nearest(pt.x + leaf.ux * 0.25, pt.y + leaf.uy * 0.25, pt.z + leaf.uz * 0.25, 2, newSurfaceHit());
    expect(nearHit.kind).toBe(SurfaceKind.Leaf);
    expect(nearHit.leaf).toBe(leaf);
    expect(nearHit.leafU).toBeCloseTo(leaf.length * 0.65, 4);

    // Surface.cast returns SurfaceKind.Leaf and holdContact preserves leaf fields
    const castHit = surface.cast(
      new THREE.Ray(new THREE.Vector3(pt.x + leaf.ux * 0.5, pt.y + leaf.uy * 0.5, pt.z + leaf.uz * 0.5), new THREE.Vector3(-leaf.ux, -leaf.uy, -leaf.uz)),
      2,
      newCastHit(),
    );
    expect(castHit).not.toBeNull();
    if (castHit === null) throw new Error("expected leaf cast hit");
    expect(castHit.kind).toBe(SurfaceKind.Leaf);
    expect(castHit.leaf).toBe(leaf);
    const saved = holdContact(castHit, newContact());
    expect(saved.leaf).toBe(leaf);
    expect(saved.leafU).toBeCloseTo(castHit.leafU, 12);

    // Body.over and Body.liftOver detect the leaf even when stance up is vertical (0, 1, 0)
    const body = new Body(ground, [], ORIGIN_START);
    const gait = new Gait(body);
    const above = new THREE.Vector3(pt.x, pt.y + 0.3, pt.z);
    const up = new THREE.Vector3(0, 1, 0);
    expect(body.over(above, up, 2)).toBeCloseTo(0.3, 2);
    expect(body.liftOver(above, up, 2, 0.5)).toBeCloseTo(0.2, 2);
    // And on open soil well below leaves, mayHoldLeaf is false
    expect(body.over(new THREE.Vector3(0, terrainHeight(0, 0) + 0.4, 0), up, 2)).toBeCloseTo(0.4, 4);

    // Trail.carryLeaves and Gait.carryLeaves track a bending leaf in lockstep
    body.trail.head.kind = SurfaceKind.Leaf;
    body.trail.head.leaf = leaf;
    body.trail.head.leafU = leaf.length * 0.65;
    body.trail.head.leafV = 0;
    body.trail.head.x = pt.x; body.trail.head.y = pt.y; body.trail.head.z = pt.z;
    const leg0 = gait.legs[0];
    if (leg0 === undefined) throw new Error("no leg");
    leg0.contact.kind = SurfaceKind.Leaf;
    leg0.contact.leaf = leaf;
    leg0.contact.leafU = leaf.length * 0.65;
    leg0.contact.leafV = 0;
    leg0.foot.set(pt.x, pt.y, pt.z);

    // Unmoved leaf -> carryLeaves is a no-op returning false
    expect(body.trail.carryLeaves()).toBe(false);

    leaves.addLoad(leaf, 1, leaf.length * 0.65);
    leaves.step(0.15);
    const yBefore = leg0.foot.y;
    gait.carryLeaves();
    expect(body.trail.carryLeaves()).toBe(true);
    expect(leg0.foot.y).toBeLessThan(yBefore - 0.1);
    leaves.clearMoved();

    // TreeField builds InstancedMeshes for trees, null for boulders, syncs dirty matrices, and disposes on unload
    const scene = new THREE.Scene();
    const barkMap = new Map<string, THREE.MeshStandardMaterial>();
    for (const t of layout.trees) {
      if (!barkMap.has(t.shape.scan.id)) barkMap.set(t.shape.scan.id, new THREE.MeshStandardMaterial());
    }
    const leafMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    const field = new TreeField(scene, layout, barkMap, leaves, leafMat);
    field.fill(leaf.tree.x, leaf.tree.z);
    const inst = [...field.instances.values()].find(i => i.tree === leaf.tree && i.a === 0 && i.b === 0);
    expect(inst?.leavesMesh).not.toBeNull();
    const mBefore = new THREE.Matrix4(), mAfter = new THREE.Matrix4();
    inst?.leavesMesh?.getMatrixAt(leaf.slot, mBefore);
    leaves.addLoad(leaf, 1, leaf.length);
    leaves.step(0.2);
    field.syncLeaves();
    inst?.leavesMesh?.getMatrixAt(leaf.slot, mAfter);
    expect(mBefore.equals(mAfter)).toBe(false);
    expect(leaf.meshDirty).toBe(false);
    // Unload disposes leavesMesh cleanly
    field.update(leaf.tree.x + 1000, leaf.tree.z + 1000);
    expect(field.stats.unloaded).toBeGreaterThan(0);
    for (const m of barkMap.values()) m.dispose();
    leafMat.dispose();
  });

  test("Trail.advance doubles interpolation step across a sticky seam and terminates if progress stalls", () => {
    let stallLo = 0, stallHi = 0, stallZ = 0, calls = 0, lastLaidZ = 0;
    const flatSurface: PathSurface = {
      nearest(x: number, y: number, z: number, _reach: number, out: SurfaceHit): SurfaceHit {
        calls++;
        const clampedZ = calls >= stallLo && calls <= stallHi ? stallZ : z;
        if (calls >= 2) lastLaidZ = clampedZ;
        out.x = x; out.y = 0; out.z = clampedZ;
        out.nx = 0; out.ny = 1; out.nz = 0;
        out.kind = SurfaceKind.Soil;
        out.gap = y;
        out.leaf = null; out.leafU = 0; out.leafV = 0;
        return out;
      },
    };
    const trail = new Trail({ x: 0, y: 0, z: 0 }, 0, flatSurface);
    // Stall only the first interpolation probe (call 2) so step doubles and completes cleanly
    calls = 0; stallLo = 2; stallHi = 2; stallZ = 0;
    trail.advance({ x: 0, y: 0, z: 0.2 });
    expect(trail.head.z).toBeCloseTo(0.2, 6);
    expect(lastLaidZ).toBeGreaterThan(0.05);

    // Stall every interpolation probe (calls >= 2) while head advances, hitting the break guard
    calls = 0; stallLo = 2; stallHi = 100; stallZ = lastLaidZ;
    trail.advance({ x: 0, y: 0, z: 0.4 });
    expect(trail.head.z).toBeCloseTo(0.4, 6);
  });
});
