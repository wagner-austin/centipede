/**
 * The trees' parts and their culling, in real games in Chromium (docs/plans/trees.md, "Mesh and draw
 * budgets" and Tests, Culling):
 * - each tree is cut by height and round its circumference, its limbs outward along their length,
 *   into separately culled meshes with one-sided bark, read back from the built geometry;
 * - from a camera beside the start tree's trunk, parts wholly behind the camera are not submitted while
 *   near bark in view is, and the same parts with frustum culling turned off are submitted, so it is the
 *   parts' own culling that leaves them out;
 * - every tree stays within the resident vertex budget, and walking each fixed route the trees never
 *   submit more than the draw-call and triangle budgets in a frame.
 *
 * A part counts as submitted when the renderer calls its onBeforeRender, which three.js does only in the
 * main pass for an object that survived culling (the shadow pass calls onBeforeShadow instead).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { isBoulderId } from "../../src/boulders.js";
import type { Game } from "../../src/game.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START } from "../../src/start.js";
import { LIMB_RING, PartKind, TRUNK_HIGH_BAND, TRUNK_HIGH_SECTORS, TRUNK_LOW_SECTORS, TRUNK_LOW_TOP } from "../../src/tree-mesh.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

/** The plan's budgets: resident vertices per tree, and tree draw calls and triangles submitted per frame. */
const RESIDENT = 250_000, CALLS = 60, TRIANGLES = 250_000;

/** Every tree mesh the game holds, each recording into `drawn` when the renderer submits it. */
function watch(g: Game, drawn: Set<THREE.Mesh>): THREE.Mesh[] {
  const meshes = g.world.trees.meshes();
  for (const m of meshes) m.onBeforeRender = (): void => { drawn.add(m); };
  return meshes;
}

/** A mesh's points in world space. */
function points(m: THREE.Mesh): THREE.Vector3[] {
  m.updateWorldMatrix(true, false);
  const pos = m.geometry.getAttribute("position"), out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  return out;
}


/**
 * The part the plan's cut puts a point in, units from the tree's foot: below 96 up, one of 8 sectors
 * round the foot; above, one of 4 sectors, by bands of 500 up from 96 and rings of 800 out. Worked from
 * the plan's words (docs/plans/trees.md, "Mesh and draw budgets"), its sectors counted from -x round
 * through -z.
 */
function plannedPart(x: number, y: number, z: number): string {
  const share = (Math.atan2(z, x) + Math.PI) / (2 * Math.PI), sector = (n: number): number => Math.min(n - 1, Math.floor(share * n));
  if (y < 96) return `trunk-low:${sector(8)}`;
  return `trunk-high:${Math.floor((y - 96) / 500)}:${sector(4)}:${Math.floor(Math.hypot(x, z) / 800)}`;
}

describe("a tree's parts", () => {
  test("are cut as the plan states, by height and round the trunk and outward along the limbs, every triangle once, all one-sided", () => {
    expect([TRUNK_LOW_TOP, TRUNK_LOW_SECTORS, TRUNK_HIGH_SECTORS, TRUNK_HIGH_BAND, LIMB_RING]).toStrictEqual([96, 8, 4, 500, 800]);
    const g = makeGame(), field = g.world.trees;
    expect(field.instances.size).toBeGreaterThan(0);
    const seenTrees = new Set<string>(), seenBoulders = new Set<string>();
    // each tree and climbable boulder built whole round its own foot, and read before the next fill unloads it
    for (const t of field.layout.trees) {
      field.fill(t.x, t.z);
      const inst = [...field.instances.values()].find(q => q.tree === t && q.a === 0 && q.b === 0);
      if (inst === undefined) throw new Error(`tree ${t.i},${t.j} not built at its own foot`);
      const isBoulder = isBoulderId(t.shape.scan.id);
      (isBoulder ? seenBoulders : seenTrees).add(`${t.i},${t.j}`);
      let triangles = 0;
      for (const m of inst.meshes) {
        // each its own mesh, culled by the renderer, and drawn from its front only
        expect(m.frustumCulled).toBe(true);
        expect(m.material instanceof THREE.MeshStandardMaterial && m.material.side === THREE.FrontSide).toBe(true);
        const pts = points(m), idx = m.geometry.getIndex(), part = m.name.split(":").slice(2).join(":");
        if (idx === null) throw new Error(`unindexed part ${m.name}`);
        if (isBoulder) {
          expect(part).toBe("boulder");
          expect(m.userData["component"]).toBe("boulder");
          expect(m.userData["kind"]).toBe(PartKind.TrunkLow);
        } else {
          expect(m.userData["kind"]).toBe(part.startsWith("trunk-low:") ? PartKind.TrunkLow : PartKind.TrunkHigh);
          for (let k = 0; k < idx.count; k += 3) {
            const c = new THREE.Vector3();
            for (let corner = 0; corner < 3; corner++) {
              const vertex = idx.getX(k + corner);
              c.add(held(pts[vertex], vertex, pts.length));
            }
            c.divideScalar(3).sub(inst.group.position);
            expect(plannedPart(c.x, c.y, c.z), `${m.name} triangle ${k / 3}`).toBe(part);
          }
        }
        triangles += idx.count / 3;
      }
      // each part once, no more than 30 of them (1 for boulders), and between them every triangle of the scan
      expect(new Set(inst.meshes.map(m => m.name)).size).toBe(inst.meshes.length);
      expect(inst.meshes.length).toBeLessThanOrEqual(isBoulder ? 1 : 30);
      expect(triangles).toBe(inst.tree.shape.scan.mesh.indices.length / 3);
    }
    expect(seenTrees.size + seenBoulders.size).toBe(field.layout.trees.length);
    expect(seenTrees.size).toBe(48);
    expect(seenBoulders.size).toBeGreaterThanOrEqual(30);
  });
});

describe("culling the trees", () => {
  test("leaves parts behind a camera beside the trunk unsubmitted while near bark in view is, and only by their own culling", () => {
    // the foot route: 5 off the start tree's bark (the crossing route's 20 puts little bark near)
    const start = ROUTES.get("foot");
    if (start === undefined) throw new Error("no foot route");
    const g = makeGame(undefined, start), drawn = new Set<THREE.Mesh>(), meshes = watch(g, drawn);
    const cam = g.camera, sphere = new THREE.Sphere(), forward = new THREE.Vector3(), ndc = new THREE.Vector3();
    // looking along the ground, low, beside the trunk so its far parts lie behind the camera plane
    g.cam.el = 0.12;
    g.cam.dist = 24;
    let behindAll = 0, seenAll = 0, most: THREE.Mesh[] = [], mostAz = 0;
    for (let k = 0; k < 8; k++) {
      g.cam.az = (k * Math.PI) / 4;
      g.render(1 / 60);
      drawn.clear();
      g.render(1 / 60);
      cam.updateMatrixWorld();
      cam.getWorldDirection(forward);
      const behind: THREE.Mesh[] = [], seen: THREE.Mesh[] = [];
      for (const m of meshes) {
        const bs = m.geometry.boundingSphere;
        if (bs === null) throw new Error(`no bounds: ${m.name}`);
        sphere.copy(bs).applyMatrix4(m.matrixWorld);
        // wholly behind the camera's own plane
        if (sphere.center.clone().sub(cam.position).dot(forward) < -sphere.radius) { behind.push(m); continue; }
        // near bark the player sees: within 60 of the camera, one of its own vertices inside the view volume
        if (sphere.center.distanceTo(cam.position) - sphere.radius > 60) continue;
        const visible = points(m).some(p => { ndc.copy(p).project(cam); return Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && Math.abs(ndc.z) <= 1; });
        if (visible) seen.push(m);
      }
      expect(behind.filter(m => drawn.has(m)).map(m => m.name)).toStrictEqual([]);
      expect(seen.filter(m => !drawn.has(m)).map(m => m.name)).toStrictEqual([]);
      behindAll += behind.length; seenAll += seen.length;
      if (behind.length > most.length) { most = behind; mostAz = g.cam.az; }
    }
    // the 12-part sapling start tree puts 6 part-views wholly behind the camera plane across the 8 azimuths
    expect(behindAll).toBeGreaterThan(4);
    expect(seenAll).toBeGreaterThan(5);
    // the control: the same view, those parts' own culling off, and every one of them is submitted
    g.cam.az = mostAz;
    for (const m of most) m.frustumCulled = false;
    g.render(1 / 60);
    drawn.clear();
    g.render(1 / 60);
    expect(most.filter(m => !drawn.has(m)).map(m => m.name)).toStrictEqual([]);
  });
});

describe("the trees' budgets", () => {
  test("hold each tree within the resident vertices, and each frame on every fixed route within the draw calls and triangles", () => {
    for (const start of [ORIGIN_START, ...ROUTES.values()]) {
      const g = makeGame(undefined, start), drawn = new Set<THREE.Mesh>();
      g.idle = 10;
      let worstCalls = 0, worstTriangles = 0;
      for (let k = 0; k < 600; k++) {
        g.tick(1 / 60);
        if (k % 20 !== 0) continue;
        watch(g, drawn);
        drawn.clear();
        g.render(1 / 60);
        let triangles = 0;
        for (const m of drawn) {
          const idx = m.geometry.getIndex();
          triangles += idx === null ? m.geometry.getAttribute("position").count / 3 : idx.count / 3;
        }
        worstCalls = Math.max(worstCalls, drawn.size);
        worstTriangles = Math.max(worstTriangles, triangles);
      }
      expect(worstCalls, `calls from ${start.x},${start.z}`).toBeLessThanOrEqual(CALLS);
      expect(worstTriangles, `triangles from ${start.x},${start.z}`).toBeLessThanOrEqual(TRIANGLES);
      // something of the trees is drawn on every route beside one; on between the two saplings stand
      // 380 apart so both load resident even while outside the downward-pitched starting view
      if (start === ROUTES.get("between")) expect(g.world.trees.instances.size).toBeGreaterThanOrEqual(3);
      else if (start !== ROUTES.get("open")) expect(worstCalls).toBeGreaterThan(0);
      for (const inst of g.world.trees.instances.values()) {
        const resident = inst.meshes.reduce((s, m) => s + m.geometry.getAttribute("position").count, 0) + 0;
        expect(resident, `tree ${inst.tree.i},${inst.tree.j}`).toBeLessThanOrEqual(RESIDENT);
      }
      g.dispose();
    }
  }, 900_000);
});
