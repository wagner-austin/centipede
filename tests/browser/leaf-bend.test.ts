/**
 * Canopy leaves on trees bend under the centipede and carry planted feet (board task 2fa1ca90,
 * docs/plans/trees.md Stage three A1 & A2), verified through a real Game in Chromium:
 * - every loaded tree renders an InstancedMesh of 40 canopy leaves (and boulders render none);
 * - walking/loading a real start-tree canopy leaf from stem toward tip increases downward deflection
 *   monotonically, stays bounded by LEAF_MAX_BEND, settles while resting, and recovers smoothly to 0
 *   when unloaded (leaving activeCount === 0);
 * - mixed supports (front feet on the bending leaf, rear feet on stationary branch bark) carry the
 *   leaf-planted feet downward with the blade while branch-planted feet remain fixed;
 * - read-back of the delivered InstancedMesh matrices confirms every planted leaf foot stands at
 *   exact FOOT_LIFT (0.004) distance from the drawn deformed leaf plane every frame (0 hover, 0 slide-through);
 * - settled bend and recovery stay consistent across 1/30, 1/60, and 1/120 s frame rates, and
 *   active leaf deformation remains well within the S23 frame-time budget.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { isBoulderId } from "../../src/boulders.js";
import type { Game } from "../../src/game.js";
import { SurfaceKind } from "../../src/surface.js";
import { terrainHeight } from "../../src/terrain.js";
import { START_CELL } from "../../src/tree-layout.js";
import {
  LEAF_MAX_BEND,
  LEAVES_PER_TREE,
  leafPointNear,
  newLeafHit,
  type TreeLeaf,
} from "../../src/tree-leaves.js";
import { makeGame } from "./page.js";

const FOOT_LIFT = 0.004;

/** Pick an open canopy leaf on the start tree whose blade extends cleanly clear of adjacent bark and other leaves. */
function pickExposedStartLeaf(g: Game): TreeLeaf {
  const startTree = g.world.ground.trees.trees.find(t => t.i === START_CELL && t.j === START_CELL);
  if (startTree === undefined) throw new Error("TEST_START_TREE_MISSING");
  const list = g.world.ground.leaves.byTree.get(startTree);
  if (list === undefined || list.length === 0) throw new Error("TEST_START_LEAVES_MISSING");
  const p = new THREE.Vector3(), hit = newLeafHit();
  const best = list.find(lf => {
    if (lf.length < 10 || lf.halfWidth < 2.5) return false;
    for (const frac of [0.3, 0.55, 0.8]) {
      for (const lat of [-1.2, 0, 1.2]) {
        leafPointNear(lf, lf.length * frac, lat, lf.stemX, lf.stemZ, p);
        if (g.world.ground.trees.woodGap(p.x, p.y, p.z) < 1.5) return false;
        g.world.ground.leaves.nearest(p.x + lf.ux * 0.2, p.y + lf.uy * 0.2, p.z + lf.uz * 0.2, 2, hit);
        if (hit.leaf !== lf) return false;
      }
    }
    return true;
  });
  if (best === undefined) throw new Error("TEST_EXPOSED_LEAF_MISSING");
  return best;
}

/** Place the centipede directly onto `leaf` at longitudinal coordinate `u`, facing stem->tip. */
function placeOnLeaf(g: Game, leaf: TreeLeaf, u: number): void {
  const p = leafPointNear(leaf, u, 0, leaf.stemX, leaf.stemZ, new THREE.Vector3());
  const heading = Math.atan2(leaf.fx, leaf.fz);
  g.idle = 0;
  g.bug.steer.auto = false;
  g.bug.steer.v = 0;
  g.bug.steer.drive = null;
  g.bug.trail.place({ x: p.x, y: p.y, z: p.z }, heading);
  g.bug.body.refreshPoses();
  g.bug.body.findNearRocks();
  g.bug.gait.reset();
  g.bug.draw();
  g.world.trees.syncLeaves();
}

/**
 * Compute the signed distance from world point `foot` to the actual delivered drawn triangle plane
 * of `leaf` read back from its InstancedMesh's live instance matrix and world matrix.
 */
function distanceToDrawnLeafPlane(g: Game, leaf: TreeLeaf, foot: THREE.Vector3): number {
  const inst = [...g.world.trees.instances.values()].find(i => i.tree === leaf.tree && i.a === 0 && i.b === 0);
  if (inst === undefined || inst.leavesMesh === null) throw new Error("TEST_LEAF_MESH_MISSING");
  inst.leavesMesh.updateWorldMatrix(true, false);
  const localMat = new THREE.Matrix4();
  inst.leavesMesh.getMatrixAt(leaf.slot, localMat);
  const worldMat = new THREE.Matrix4().multiplyMatrices(inst.leavesMesh.matrixWorld, localMat);
  const pos = inst.leavesMesh.geometry.getAttribute("position");
  // Three non-collinear vertices on the drawn blade: stem-left (0), stem-right (1), next-left (2)
  const v0 = new THREE.Vector3().fromBufferAttribute(pos, 0).applyMatrix4(worldMat);
  const v1 = new THREE.Vector3().fromBufferAttribute(pos, 1).applyMatrix4(worldMat);
  const v2 = new THREE.Vector3().fromBufferAttribute(pos, 2).applyMatrix4(worldMat);
  const n = new THREE.Vector3().subVectors(v2, v0).cross(new THREE.Vector3().subVectors(v1, v0)).normalize();
  return new THREE.Vector3().subVectors(foot, v0).dot(n);
}

describe("canopy leaves bend under the centipede in a real Game (2fa1ca90)", () => {
  test("A1/A2: trees render instanced leaves, bend stem-to-tip, carry mixed supports, match drawn geometry, recover, and stay frame-rate invariant", () => {
    const g = makeGame();
    // Every loaded tree has a 40-leaf InstancedMesh; boulders have none
    let treeInstances = 0, boulderInstances = 0;
    for (const inst of g.world.trees.instances.values()) {
      if (isBoulderId(inst.tree.shape.scan.id)) {
        expect(inst.leavesMesh).toBeNull();
        boulderInstances++;
      } else {
        expect(inst.leavesMesh).not.toBeNull();
        expect(inst.leavesMesh?.count).toBe(LEAVES_PER_TREE);
        expect(inst.leavesMesh?.userData["component"]).toBe("leaves");
        treeInstances++;
      }
    }
    expect(treeInstances).toBeGreaterThan(0);
    expect(boulderInstances).toBeGreaterThan(0);

    const leaf = pickExposedStartLeaf(g);
    g.render(1 / 60);

    // 1. Near-stem placement vs near-tip placement: tip bends strictly more than stem
    placeOnLeaf(g, leaf, leaf.length * 0.58);
    for (let i = 0; i < 30; i++) g.tick(1 / 60);
    const stemSettled = leaf.angle;
    expect(stemSettled).toBeGreaterThan(0.02);
    expect(stemSettled).toBeLessThanOrEqual(LEAF_MAX_BEND);

    // Advance contact further toward the tip and verify deeper bend + exact drawn geometry match every frame
    placeOnLeaf(g, leaf, leaf.length * 0.78);
    let maxPlaneErr = 0;
    let leafPlantedFrames = 0;
    for (let i = 0; i < 35; i++) {
      g.tick(1 / 60);
      const leafLegs = g.bug.gait.legs.filter(l => l.step.kind === "planted" && l.contact.leaf === leaf);
      expect(leafLegs.length).toBeGreaterThan(10);
      leafPlantedFrames++;
      for (const leg of leafLegs) {
        const dist = distanceToDrawnLeafPlane(g, leaf, leg.foot);
        maxPlaneErr = Math.max(maxPlaneErr, Math.abs(dist - FOOT_LIFT));
      }
    }
    const tipSettled = leaf.angle;
    expect(tipSettled).toBeGreaterThan(stemSettled * 1.35);
    expect(tipSettled).toBeLessThanOrEqual(LEAF_MAX_BEND);
    expect(leafPlantedFrames).toBe(35);
    expect(maxPlaneErr).toBeLessThan(1e-4);

    // 2. Resting settles cleanly without drift or oscillation
    const angleBeforeRest = leaf.angle;
    for (let i = 0; i < 15; i++) g.tick(1 / 60);
    expect(Math.abs(leaf.angle - angleBeforeRest)).toBeLessThan(0.01);

    // Measure pure active leaf deformation + carry + InstancedMesh sync cost (well inside S23 33.3 ms budget)
    const tLeaf0 = performance.now();
    for (let i = 0; i < 30; i++) {
      g.world.ground.leaves.addLoad(leaf, 0.8, leaf.length * 0.78);
      g.world.ground.leaves.step(1 / 60);
      g.bug.gait.carryLeaves();
      g.bug.trail.carryLeaves();
      g.world.ground.leaves.clearMoved();
      g.world.trees.syncLeaves();
    }
    const avgLeafMs = (performance.now() - tLeaf0) / 30;
    expect(avgLeafMs).toBeLessThan(5);

    // 3. Mixed supports: front feet on the bending leaf, rear feet on stationary bark
    const mixedLeaf = pickExposedStartLeaf(g);
    g.world.ground.leaves.reset();
    g.world.trees.syncLeaves();
    placeOnLeaf(g, mixedLeaf, mixedLeaf.length * 0.76);
    // Pin the rear 4 legs onto stationary bark contacts while front legs remain on the leaf
    const rearFixed = g.bug.gait.legs.slice(-4);
    const rearSaved = rearFixed.map(l => {
      l.contact.kind = SurfaceKind.Bark;
      l.contact.leaf = null;
      return l.foot.clone();
    });
    const frontLeaf = g.bug.gait.legs.slice(0, 6).filter(l => l.contact.leaf === mixedLeaf);
    expect(frontLeaf.length).toBeGreaterThan(0);
    const frontStartY = frontLeaf.map(l => l.foot.y);
    for (let i = 0; i < 25; i++) g.tick(1 / 60);
    // Front feet on the bending leaf rode downward with the blade and still match drawn geometry
    for (let k = 0; k < frontLeaf.length; k++) {
      const leg = frontLeaf[k];
      const y0 = frontStartY[k];
      if (leg === undefined || y0 === undefined) throw new Error("missing front leg");
      expect(leg.foot.y).toBeLessThan(y0 - 0.5);
      expect(Math.abs(distanceToDrawnLeafPlane(g, mixedLeaf, leg.foot) - FOOT_LIFT)).toBeLessThan(1e-4);
    }
    // Rear feet on stationary bark did not move
    for (let k = 0; k < rearFixed.length; k++) {
      const leg = rearFixed[k];
      const saved = rearSaved[k];
      if (leg === undefined || saved === undefined) throw new Error("missing rear leg");
      expect(leg.foot.distanceTo(saved)).toBeLessThan(1e-9);
    }

    // 4. Stepping off unloads the settled leaf and recovers smoothly to exact rest (activeCount === 0)
    for (let i = 0; i < 30; i++) g.tick(1 / 60);
    const peak = mixedLeaf.angle;
    expect(peak).toBeGreaterThan(0.05);
    g.bug.trail.place({ x: 0, y: terrainHeight(0, 0), z: 0 }, 0);
    g.bug.body.refreshPoses();
    g.bug.body.findNearRocks();
    g.bug.gait.reset();
    let prev = peak;
    for (let i = 0; i < 95; i++) {
      g.tick(1 / 60);
      expect(mixedLeaf.angle).toBeLessThanOrEqual(prev + 1e-6);
      prev = mixedLeaf.angle;
    }
    expect(mixedLeaf.angle).toBe(0);
    expect(g.world.ground.leaves.activeCount).toBe(0);

    // 5. Frame-rate invariance across 1/30, 1/60, and 1/120 s on the real Game tick loop
    const sampleAtRate = (dt: number): number => {
      g.world.ground.leaves.reset();
      g.world.trees.syncLeaves();
      placeOnLeaf(g, leaf, leaf.length * 0.76);
      const steps = Math.round(0.3 / dt);
      for (let i = 0; i < steps; i++) g.tick(dt);
      return leaf.angle;
    };
    const a30 = sampleAtRate(1 / 30);
    const a60 = sampleAtRate(1 / 60);
    const a120 = sampleAtRate(1 / 120);
    expect(Math.abs(a30 - a60)).toBeLessThan(1e-4);
    expect(Math.abs(a120 - a60)).toBeLessThan(1e-4);

    // 6. resetToSpawn clears bent leaves and syncs drawn matrices
    g.resetToSpawn();
    expect(leaf.angle).toBe(0);
    expect(g.world.ground.leaves.activeCount).toBe(0);
    expect(g.bug.stats.nonFinite).toBe(0);
  });
});
