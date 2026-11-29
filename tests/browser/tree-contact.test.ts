/**
 * The centipede against the delivered tree meshes, in real games in Chromium (docs/plans/trees.md,
 * Traversal (revision 4) and Tests). The oracle reads only the built bark geometry (bark-oracle.ts):
 * it is first checked on a plane whose inside is known, then shown to fail a pose put deliberately
 * into a trunk, and then a sweep of autopilot walks begun beside the trunks must travel, plant its
 * feet beside the bark of several trees and sides, and never put a leg, body or antenna point into
 * bark, nor a leg into the ground, a stretch past its limit or a number that is not finite.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { ROUTES } from "../../src/routes.js";
import type { StartPose } from "../../src/start.js";
import { WALL_CLEARANCE } from "../../src/steering.js";
import { terrainHeight } from "../../src/terrain.js";
import { newWallHit } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { BARK_TOLERANCE, BarkOracle, bugPoints } from "./bark-oracle.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;

/**
 * Where the sweep's walks begin: heads 4 off a trunk's bark in the world drawn from seed 0, heading
 * along it, the body behind more than WALL_CLEARANCE off every wall, on two opposite sides of each tree
 * (found by marching out from each foot along headings 0.3 and 0.3 + pi until the bark was 4 off, then
 * taking the first tangent whose 13 units behind the head lie more than WALL_CLEARANCE + 0.3 off every
 * wall), in the order the trees are placed. Re-derived by that rule on 2026-11-29 for the exact wall
 * field, which moved each start up to half a unit.
 */
const SWEEP: readonly StartPose[] = [
  { x: -999.7, z: -834.7, heading: 2.135 },
  { x: 894.5, z: 823.2, heading: 1.454 },
  { x: 96.4, z: -850.4, heading: -1.183 },
  { x: 19.6, z: 901.1, heading: 1.362 },
  { x: -906.2, z: 65.4, heading: -1.707 },
  { x: -972.8, z: -150.1, heading: 1.29 },
  { x: 66.3, z: 379.6, heading: 2.036 },
  { x: -47.1, z: 12.9, heading: 1.698 },
];
/** Each walk's length, in the centipede's own seconds. */
const WALK = 60;
/** A planted foot counts as beside bark within this of it (docs/plans/trees.md, Traversal (revision 4)). */
const BESIDE = 2;

/** A part as the tree field makes one: its geometry, named and marked for the oracle. */
function part(geo: THREE.BufferGeometry, tree: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geo);
  mesh.name = `tree:${tree}:trunk-low:0`;
  mesh.userData["component"] = "trunk";
  return mesh;
}

describe("the bark oracle", () => {
  test("finds a point behind a face inside and one in front of it outside, beyond the tolerance only", () => {
    // a square 4 across in the plane y = 1, facing up, cut 4 by 4 into 32 triangles
    const mesh = part(new THREE.PlaneGeometry(4, 4, 4, 4).rotateX(-Math.PI / 2).translate(0, 1, 0), "9,9");
    const oracle = new BarkOracle();
    oracle.index([mesh]);
    expect(oracle.triangles).toBe(32);
    expect(oracle.inside(new THREE.Vector3(0.3, 0.9, 0.2), BARK_TOLERANCE)).toBe("tree:9,9:trunk");
    expect(oracle.inside(new THREE.Vector3(0.3, 1.1, 0.2), BARK_TOLERANCE)).toBeNull();
    expect(oracle.inside(new THREE.Vector3(0.3, 0.99, 0.2), BARK_TOLERANCE)).toBeNull();
    const n = oracle.nearest(new THREE.Vector3(0.3, 1.5, -0.7));
    expect(n.map(x => [x.solid, x.distance])).toStrictEqual([["tree:9,9:trunk", 0.5]]);
    expect(n[0]?.signed).toBeCloseTo(0.5, 12);
    // nothing of it within a cell (2) of a far point, nor of one just over 2 above it
    expect(oracle.nearest(new THREE.Vector3(30, 1, 0))).toStrictEqual([]);
    expect(oracle.nearest(new THREE.Vector3(0, 3.01, 0))).toStrictEqual([]);
    expect(oracle.nearest(new THREE.Vector3(0, 2.99, 0)).length).toBe(1);
    // a mesh read once is not read again, and a far mesh hashed into far cells is never met near the square
    oracle.index([mesh]);
    expect(oracle.triangles).toBe(32);
    oracle.index([part(new THREE.PlaneGeometry(4, 4, 4, 4).rotateX(-Math.PI / 2).translate(4096 * 2, 1, 0), "8,8")]);
    expect(oracle.nearest(new THREE.Vector3(0.3, 1.5, 0.2)).map(x => x.solid)).toStrictEqual(["tree:9,9:trunk"]);
  });

  test("fails a centipede's pose moved so one foot is 0.1 inside a trunk, and passes it moved 0.1 outside", () => {
    const start = ROUTES.get("crossing");
    if (start === undefined) throw new Error("no crossing route");
    const g = makeGame(undefined, start), oracle = new BarkOracle(), meshes = g.world.trees.meshes();
    oracle.index(meshes);
    // the largest triangle of the start tree's low trunk whose middle is 50 to 70 above its foot, and its face
    const own = [...g.world.trees.instances.values()].find(i => i.tree.i === 1 && i.tree.j === 1);
    if (own === undefined) throw new Error("the start tree is not built");
    let mid = new THREE.Vector3(), face = new THREE.Vector3(), best = 0;
    for (const m of own.meshes.filter(q => q.name.includes(":trunk-low:"))) {
      m.updateWorldMatrix(true, false);
      const pos = m.geometry.getAttribute("position"), idx = m.geometry.getIndex();
      if (idx === null) throw new Error(`unindexed ${m.name}`);
      for (let k = 0; k < idx.count; k += 3) {
        const [a, b, c] = [0, 1, 2].map(o => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(k + o)).applyMatrix4(m.matrixWorld));
        if (a === undefined || b === undefined || c === undefined) throw new Error("a triangle of fewer than three corners");
        const centre = a.clone().add(b).add(c).divideScalar(3), n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.length() / 2;
        if (centre.y - own.tree.y < 50 || centre.y - own.tree.y > 70 || area <= best) continue;
        best = area; mid = centre; face = n.normalize();
      }
    }
    expect(best).toBeGreaterThan(0.05);
    // one frame poses the legs and antennae (a new Game has placed only its body until its first tick)
    g.tick(DT);
    const pose = bugPoints(g.bug), foot = g.bug.gait.legs[0]?.foot;
    if (foot === undefined) throw new Error("no leg");
    const placed = (depth: number): THREE.Vector3[] => {
      const shift = mid.clone().addScaledVector(face, depth).sub(foot);
      return pose.map(p => p.clone().add(shift));
    };
    const inBark = (points: THREE.Vector3[]): number => points.filter(p => oracle.inside(p, BARK_TOLERANCE) !== null).length;
    expect(inBark(pose)).toBe(0);
    expect(inBark(placed(-0.1))).toBeGreaterThanOrEqual(1);
    expect(oracle.inside(mid.clone().addScaledVector(face, -0.1), BARK_TOLERANCE)).toBe("tree:1,1:trunk");
    expect(oracle.inside(mid.clone().addScaledVector(face, 0.1), BARK_TOLERANCE)).toBeNull();
  });
});

describe("the antennae", () => {
  test("stay out of the bark where it rises from soil lower than its tree's foot, between the contact grid's cells", () => {
    // an antenna feeling the bark at a foot went 0.09 into it while the grid's floor, sampled at cell
    // middles, stood under the bark there (first seen beside tree 1,1). The sweep's start on tree 0,0's
    // far side feels the bark at its foot over soil lower than the tree's own foot, up to 0.14 lower
    const g = makeGame(undefined, held(SWEEP[1], 1, SWEEP.length)), oracle = new BarkOracle(), inside: string[] = [];
    g.idle = 10;
    let near = 0, lower = 0, off = 0;
    for (let k = 0; k < 300; k++) {
      g.tick(DT);
      oracle.index(g.world.trees.meshes());
      for (const p of g.bug.antennaPoints) {
        const found = oracle.nearest(p), nearest = Math.min(...found.map(n => n.distance));
        if (nearest < 0.2) {
          near++;
          // the tree whose bark it feels, by the solid's name, tree:<i>,<j>:trunk
          const id = found.find(n => n.distance === nearest)?.solid.split(":")[1];
          const tree = g.world.trees.layout.trees.find(t => `${String(t.i)},${String(t.j)}` === id);
          if (tree !== undefined && terrainHeight(p.x, p.z) < tree.y - 0.01) lower++;
        }
        if (nearest > 0.2 && nearest < 1) off++;
        const solid = oracle.inside(p, BARK_TOLERANCE);
        if (solid !== null) inside.push(`${solid} at ${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)} frame ${String(k)}`);
      }
    }
    g.dispose();
    expect(inside.slice(0, 10)).toStrictEqual([]);
    // and they did feel the bark, within 0.2 of it, over soil lower than the tree's foot, while points
    // farther off than the 0.01 they keep were left where the pose put them, not drawn onto the bark
    expect([near > 20, lower > 20, off > 20]).toStrictEqual([true, true, true]);
  });
});

describe("walking past trees", () => {
  test("plants its feet beside the bark of several trees and sides, and keeps every point out of the bark and every leg out of the ground", () => {
    let beside = 0, travel = 0;
    const sides = new Set<string>(), inside: string[] = [];
    for (const start of SWEEP) {
      const g = makeGame(undefined, start), hit = newWallHit();
      // the whole body starts clear of every wall by more than the head keeps
      for (let b = 0; b <= 13; b++) {
        expect(g.world.ground.trees.wall(start.x - Math.sin(start.heading) * b, start.z - Math.cos(start.heading) * b, true, hit).dist).toBeGreaterThan(WALL_CLEARANCE);
      }
      g.idle = 10;
      const oracle = new BarkOracle();
      let hx = g.bug.trail.head.x, hz = g.bug.trail.head.z;
      for (let k = 0; k < Math.round(WALK / TEMPO / DT); k++) {
        g.tick(DT);
        oracle.index(g.world.trees.meshes());
        const h = g.bug.trail.head;
        travel += Math.hypot(h.x - hx, h.z - hz); hx = h.x; hz = h.z;
        // a frame beside bark: some planted foot within BESIDE of a tree's built surface; the side is
        // which quarter round that tree's foot the foot is in
        let near: { solid: string; x: number; z: number } | null = null;
        for (const leg of g.bug.gait.legs) {
          if (leg.step.kind !== "planted") continue;
          for (const n of oracle.nearest(leg.foot)) if (n.distance <= BESIDE) near = { solid: n.solid, x: leg.foot.x, z: leg.foot.z };
        }
        if (near !== null) {
          beside++;
          const ij = near.solid.split(":")[1];
          const tree = g.world.ground.trees.trees.find(t => `${t.i},${t.j}` === ij);
          if (tree === undefined) throw new Error(`no tree ${near.solid}`);
          const quarter = Math.floor((Math.atan2(near.z - tree.z, near.x - tree.x) + Math.PI) / (Math.PI / 2));
          sides.add(`${near.solid}:${quarter}`);
        }
        if (k % 2 === 0) {
          for (const p of bugPoints(g.bug)) {
            const solid = oracle.inside(p, BARK_TOLERANCE);
            if (solid !== null) inside.push(`${solid} at ${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)} frame ${k} from ${start.x},${start.z}`);
          }
        }
      }
      const s = g.bug.stats;
      expect([s.legInSurface, s.stretchOver, s.nonFinite]).toStrictEqual([0, 0, 0]);
      expect(s.minBodyWall).toBeGreaterThan(WALL_CLEARANCE - 0.1);
      g.dispose();
    }
    expect(inside.slice(0, 20)).toStrictEqual([]);
    expect(beside).toBeGreaterThanOrEqual(300);
    expect(sides.size).toBeGreaterThanOrEqual(3);
    expect(travel).toBeGreaterThanOrEqual(400);
  }, 900_000);
});
