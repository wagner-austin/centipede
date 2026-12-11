/**
 * The world's trees and the ground they stand in: where placeTrees puts them, the start tree's bark and
 * every other footprint clear of the starting body, the layout's queries matching each tree's own
 * shape read the shortest way round the world (a brute-force reading of every tree), the same answers
 * at every twin of a point, and the ground's surface, body, inside, walls and bark clearance worked by
 * hand over a box and a ramp of known size (tests/tree-fixtures.ts).
 */
import * as THREE from "three";
import { beforeEach, describe, expect, test } from "vitest";
import islandTree01 from "../src/assets/trees/island_tree_01.trunk.bin?inline";
import islandTree02 from "../src/assets/trees/island_tree_02.trunk.bin?inline";
import islandTree03 from "../src/assets/trees/island_tree_03.trunk.bin?inline";
import quiverTree01 from "../src/assets/trees/quiver_tree_01.trunk.bin?inline";
import { NONE } from "../src/grid.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START, startGap, type StartPose } from "../src/start.js";
import { CLEARANCE } from "../src/steering.js";
import { ROUTES } from "../src/routes.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "../src/terrain.js";
import {
  BURIED, GROVE_RADIUS, GROVE_TREES, SCALE, SCANS, SOIL_LINE, START_CELL, TREE_CELL, TREE_JITTER, TreeLayout, blocksStart, placeTrees, type PlacedTree,
} from "../src/tree-layout.js";
import { dataUrlBytes, decodeTrunk, type TrunkMesh } from "../src/tree-scan.js";
import { barkGap, barkNearest, newBarkHit } from "../src/bark-nearest.js";
import {
  GRID_RES, METRE, START_CLEAR, barkTop, buildScan, fromScan, nearestWall, newWallHit, standTree, type ScanModel, type TreeShape, type WallHit,
} from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { fnv1a32 } from "../src/world/hash.js";
import { seededRandom } from "../src/world/random.js";
import { box as boxScan, isBark, ramp as rampScan, ridgeMesh } from "./tree-fixtures.js";

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
// the world's trees, the layout and the fixtures' scans, made afresh for each case (tests/tree-fixtures.ts says why)
let WORLD: readonly PlacedTree[], LAYOUT: TreeLayout, BOX: ScanModel, RAMP: ScanModel;
beforeEach(() => { WORLD = placeTrees(0, ORIGIN_START); LAYOUT = new TreeLayout(WORLD); BOX = boxScan(); RAMP = rampScan(); });
const STARTS: readonly StartPose[] = [ORIGIN_START, { x: 0, z: 0, heading: 2.1 }, { x: 37, z: -12, heading: 4.4 }];

/** Each bark cell of a tree's scan, as the world point of its middle. */
function barkCells(t: PlacedTree): { x: number; z: number }[] {
  const m = t.shape.scan, out: { x: number; z: number }[] = [], p = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < m.n * m.n; k++) {
    if (!isBark(m, k)) continue;
    fromScan(t.shape, m.ox + ((k % m.n) + 0.5) * GRID_RES, 0, m.oz + (Math.floor(k / m.n) + 0.5) * GRID_RES, p);
    out.push({ x: t.x + p.x, z: t.z + p.z });
  }
  return out;
}

describe("placing the world's trees", () => {
  test("puts three varied species in each grove cell, each at a drawn scale and turn on the soil", () => {
    expect(TREE_CELL).toBe(500);
    expect(TREE_JITTER).toBe(55);
    expect(GROVE_TREES).toBe(3);
    const perSide = WORLD_SIZE / TREE_CELL;
    const expectedIds: [number, number][] = [];
    for (let j = 0; j < perSide; j++) for (let i = 0; i < perSide; i++) {
      for (let slot = 0; slot < GROVE_TREES; slot++) expectedIds.push([i + slot * perSide, j]);
    }
    expect(WORLD.map(t => [t.i, t.j])).toStrictEqual(expectedIds);
    expect(new Set(WORLD.map(t => t.shape.scan.id)).size).toBe(SCANS.length);
    for (const t of WORLD) {
      const slot = Math.floor(t.i / perSide), ci = t.i % perSide, which = (ci + t.j + slot) % SCANS.length;
      expect(t.shape.scan).toBe(held(SCANS[which], which, SCANS.length));
      expect(t.shape.scale).toBeGreaterThanOrEqual(SCALE.lo);
      expect(t.shape.scale).toBeLessThan(SCALE.hi);
      expect(t.shape.turn).toBeGreaterThanOrEqual(0);
      expect(t.shape.turn).toBeLessThan(2 * Math.PI);
      expect(t.y).toBe(terrainHeight(t.x, t.z));
    }
  });

  test.each([0, 1, 77, 123456])("in world %i keeps every primary tree within its jitter and companion trees within GROVE_RADIUS", seed => {
    const trees = placeTrees(seed, ORIGIN_START), perSide = WORLD_SIZE / TREE_CELL;
    for (const t of trees) {
      for (const c of [t.x, t.z]) { expect(c).toBeGreaterThanOrEqual(-WORLD_SIZE / 2); expect(c).toBeLessThan(WORLD_SIZE / 2); }
      if (t.i === START_CELL && t.j === START_CELL) continue;
      if (t.i < perSide) {
        expect(Math.abs(wrapCoord(t.x - (t.i - START_CELL) * TREE_CELL))).toBeLessThanOrEqual(TREE_JITTER);
        expect(Math.abs(wrapCoord(t.z - (t.j - START_CELL) * TREE_CELL))).toBeLessThanOrEqual(TREE_JITTER);
      } else {
        const primary = trees.find(p => p.i === t.i % perSide && p.j === t.j);
        if (primary === undefined) throw new Error(`no primary for ${t.i},${t.j}`);
        const d = Math.hypot(wrapCoord(t.x - primary.x), wrapCoord(t.z - primary.z));
        expect(d).toBeGreaterThanOrEqual(GROVE_RADIUS.lo - 1e-6);
        expect(d).toBeLessThanOrEqual(GROVE_RADIUS.hi + 1e-6);
      }
    }
  });

  test.each([0, 1, 77])("in world %i stands the start tree straight ahead, its nearest bark START_CLEAR off the starting body", seed => {
    for (const start of STARTS) {
      const own = placeTrees(seed, start).find(t => t.i === START_CELL && t.j === START_CELL);
      if (own === undefined) throw new Error("no start tree");
      // straight ahead of the head
      const ax = wrapCoord(own.x - start.x), az = wrapCoord(own.z - start.z), ahead = Math.hypot(ax, az);
      expect(ax).toBeCloseTo(Math.sin(start.heading) * ahead, 6);
      expect(az).toBeCloseTo(Math.cos(start.heading) * ahead, 6);
      // each bark cell taken as the disc round its square, its middle less half its diagonal, as standOff
      // takes it: none nearer the body than START_CLEAR, so no point of any square is, and the nearest
      // within a diagonal of it, so no nearer stand was free
      const gap = startGap(start), half = GRID_RES * Math.SQRT1_2 * own.shape.k;
      const nearest = Math.min(...barkCells(own).map(c => gap(c.x, c.z) - half));
      expect(nearest).toBeGreaterThanOrEqual(START_CLEAR - 1e-6);
      expect(nearest).toBeLessThan(START_CLEAR + 2 * half);
    }
  });

  test.each([0, 1, 77, 123456])("in world %i keeps every other tree's whole footprint START_CLEAR off the starting body", seed => {
    for (const start of STARTS) for (const t of placeTrees(seed, start)) {
      if (t.i === START_CELL && t.j === START_CELL) continue;
      // each bark cell's square, every point of it within half its diagonal of its middle
      const gap = startGap(start), half = GRID_RES * Math.SQRT1_2 * t.shape.k;
      for (const c of barkCells(t)) expect(gap(c.x, c.z) - half).toBeGreaterThanOrEqual(START_CLEAR);
    }
  });

  test("refuses a start inside another tree's footprint, naming the tree, its distance and its footprint to a tenth", () => {
    const other = held(WORLD[0], 0, WORLD.length);
    expect(() => placeTrees(0, { x: other.x, z: other.z, heading: 0 }))
      .toThrow(new RegExp(`^TREE_START_BLOCKED: tree 0,0 stands 0\\.0 from the start, its footprint ${other.shape.footprint.toFixed(1).replace(".", "\\.")}$`));
  });

  test("counts a foot as blocking the start when it is nearer than START_CLEAR past its footprint, and not when it is exactly that far", () => {
    // 125 is a footprint of 100 and the clearance of 25; 125 - 2^-46 is the double just below it
    expect(blocksStart(125, 100)).toBe(false);
    expect(blocksStart(125 - 2 ** -46, 100)).toBe(true);
    expect(blocksStart(300, 100)).toBe(false);
  });

  test("draws each other tree's scale, turn and place from its cell's own stream of the seed, in that order", () => {
    const perSide = WORLD_SIZE / TREE_CELL;
    for (let seed = 0; seed < 20; seed++) {
      const trees = placeTrees(seed, ORIGIN_START);
      for (const t of trees) {
        const rng = seededRandom(fnv1a32(`tree:${t.i}:${t.j}`) ^ seed);
        expect(t.shape.scale).toBe(SCALE.lo + rng() * (SCALE.hi - SCALE.lo));
        expect(t.shape.turn).toBe(rng() * 2 * Math.PI);
        if (t.i === START_CELL && t.j === START_CELL) continue;
        if (t.i < perSide) {
          expect(t.x).toBe(wrapCoord((t.i - START_CELL) * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER));
          expect(t.z).toBe(wrapCoord((t.j - START_CELL) * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER));
        }
      }
    }
  });

  test("keeps each scan's bark from BURIED under its soil line up, as the plan reads the scans", () => {
    expect(SOIL_LINE).toStrictEqual({ island_tree_01: 0.05, island_tree_02: 0.06, island_tree_03: 0.03, quiver_tree_01: 0.05 });
    expect(BURIED).toBe(0.02);
    const plan = new Map([
      ["island_tree_01", { bytes: islandTree01, line: 0.05, cut: 80 }],
      ["quiver_tree_01", { bytes: quiverTree01, line: 0.05, cut: 82 }],
      ["island_tree_03", { bytes: islandTree03, line: 0.03, cut: 164 }],
      ["island_tree_02", { bytes: islandTree02, line: 0.06, cut: 61 }],
    ]);
    const y = (m: TrunkMesh, t: number, c: number): number => {
      const q = t + c, k = held(m.indices[q], q, m.indices.length) * 3 + 1;
      return held(m.positions[k], k, m.positions.length);
    };
    for (const scan of SCANS) {
      const p = plan.get(scan.id);
      if (p === undefined) throw new Error(`no plan row for ${scan.id}`);
      const raw = decodeTrunk(dataUrlBytes(p.bytes));
      let keep = 0;
      for (let t = 0; t < raw.indices.length; t += 3) if (Math.max(y(raw, t, 0), y(raw, t, 1), y(raw, t, 2)) > p.line - BURIED) keep++;
      expect(scan.mesh.indices.length).toBe((keep + 3 * p.cut - 2) * 3);
      expect(keep * 3).toBeLessThan(raw.indices.length);
      for (let t = 0; t < keep * 3; t += 3) {
        expect(Math.max(y(scan.mesh, t, 0), y(scan.mesh, t, 1), y(scan.mesh, t, 2))).toBeGreaterThan(-BURIED - 1e-7);
      }
    }
  });

  test("differs from world to world and is the same each time for one", () => {
    expect(placeTrees(0, ORIGIN_START)).toStrictEqual(WORLD);
    expect(placeTrees(1, ORIGIN_START).map(t => t.x)).not.toStrictEqual(WORLD.map(t => t.x));
  });

  test("refuses a start pose whose body enters or crowds any tree's bark, and accepts ORIGIN_START and every route", () => {
    const own = WORLD.find(t => t.i === START_CELL && t.j === START_CELL);
    if (own === undefined) throw new Error("no start tree");
    // ORIGIN_START keeps full START_CLEAR; every fixed route (including close-to-bark foot) passes CLEARANCE
    expect(LAYOUT.assertStartClear(ORIGIN_START, START_CLEAR)).toBeGreaterThanOrEqual(START_CLEAR);
    for (const start of ROUTES.values()) expect(LAYOUT.assertStartClear(start, CLEARANCE)).toBeGreaterThanOrEqual(CLEARANCE);
    // Starting inside the start tree's wood (or its wrapped twin) throws START_IN_TREE naming start and tree
    expect(() => LAYOUT.assertStartClear({ x: own.x, z: own.z, heading: 0 }, CLEARANCE))
      .toThrow(new RegExp(`^START_IN_TREE: start \\(${own.x.toFixed(1)}, ${own.z.toFixed(1)}, heading 0\\.000\\) comes within 0\\.00 of tree ${own.i},${own.j}`));
    expect(() => LAYOUT.assertStartClear({ x: own.x + WORLD_SIZE, z: own.z, heading: 0 }, CLEARANCE))
      .toThrow(new RegExp(`^START_IN_TREE:.*tree ${own.i},${own.j}`));
    // A start whose head is clear but whose trailing body enters another tree's bark is also refused
    const other = held(WORLD[0], 0, WORLD.length);
    const tailInTree: StartPose = { x: other.x, z: other.z + 6, heading: 0 };
    expect(() => LAYOUT.assertStartClear(tailInTree, CLEARANCE))
      .toThrow(new RegExp(`^START_IN_TREE:.*tree ${other.i},${other.j}`));
  });
});

/** Point (x, z) in tree t's frame, the shortest way round the world, worked independently of the layout. */
const local = (t: PlacedTree, x: number, z: number): [number, number] => {
  const w = (d: number): number => d - WORLD_SIZE * Math.round(d / WORLD_SIZE);
  return [w(x - t.x), w(z - t.z)];
};

/** Points near the world's trees, over their bark and trunks and up into them, some across the wrap edge. */
function points(n: number): [number, number, number][] {
  const next = seededRandom(31), out: [number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const which = Math.floor(next() * WORLD.length), t = held(WORLD[which], which, WORLD.length), a = next() * 2 * Math.PI, d = next() * (t.shape.footprint + 40);
    const twin = Math.floor(next() * 3) - 1, x = t.x + Math.cos(a) * d + twin * WORLD_SIZE, z = t.z + Math.sin(a) * d;
    out.push([x, t.y - 5 + next() * 60, z]);
  }
  return out;
}

describe("the layout's queries", () => {
  test("rise as the highest walkable bark of any tree above the soil there, read in its frame", () => {
    // the scans' walkable bark is a few cells (docs/plans/trees.md), so each is sampled, beside points round the trees
    const walkable: [number, number, number][] = [];
    for (const t of WORLD) {
      const m = t.shape.scan, p = { x: 0, y: 0, z: 0 };
      for (let k = 0; k < m.n * m.n; k++) {
        if (!(held(m.floor[k], k, m.floor.length) > NONE)) continue;
        fromScan(t.shape, m.ox + ((k % m.n) + 0.5) * GRID_RES, 0, m.oz + (Math.floor(k / m.n) + 0.5) * GRID_RES, p);
        walkable.push([t.x + p.x, 0, t.z + p.z]);
      }
    }
    expect(walkable.length).toBeGreaterThan(0);
    let raised = 0;
    for (const [x, , z] of [...walkable, ...points(600)]) {
      let rise = 0;
      for (const t of WORLD) { const [lx, lz] = local(t, x, z); rise = Math.max(rise, t.y + barkTop(t.shape, lx, lz) - terrainHeight(x, z)); }
      expect(LAYOUT.rise(x, z)).toBeCloseTo(rise, 9);
      if (rise > 0) raised++;
    }
    expect(raised).toBeGreaterThan(0);
  });

  test("find wood and its gap as the nearest tree's bark does", () => {
    let inside = 0;
    for (const [x, y, z] of points(600)) {
      // the nearest tree's bark, or where none is near, deep in a tree's wood before outside them all
      let gap = Infinity;
      for (const t of WORLD) {
        const [lx, lz] = local(t, x, z), g = barkGap(t.shape, lx, y - t.y, lz);
        if (Math.abs(g) < Math.abs(gap) || (g === -Infinity && gap === Infinity)) gap = g;
      }
      expect(LAYOUT.woodGap(x, y, z)).toBe(gap);
      // within a whisker either way of the bark too, as a foot's or a cast's start check asks
      expect([-0.01, 0, 0.01].map(w => LAYOUT.insideWood(x, y, z, w))).toStrictEqual([gap < -0.01, gap < 0, gap < 0.01]);
      if (gap < 0) inside++;
    }
    expect(inside).toBeGreaterThan(20);
  });

  test("find the nearest bark as the nearest tree's does, in world coordinates at the point's own twin, within any reach", () => {
    const rng = seededRandom(47), got = newBarkHit(), one = newBarkHit();
    let near = 0;
    for (const [x, y, z] of points(600)) {
      const reach = rng() < 0.5 ? Infinity : rng() * 3;
      let want = { gap: Infinity, at: [0, 0, 0], out: [0, 1, 0] };
      for (const t of WORLD) {
        const [lx, lz] = local(t, x, z);
        barkNearest(t.shape, lx, y - t.y, lz, reach, null, one);
        if (Math.abs(one.gap) < Math.abs(want.gap)) want = { gap: one.gap, at: [x - lx + one.x, t.y + one.y, z - lz + one.z], out: [one.nx, one.ny, one.nz] };
      }
      LAYOUT.woodNearest(x, y, z, reach, null, got);
      expect(got.gap).toBe(want.gap);
      if (want.gap === Infinity) continue;
      near++;
      expect([got.x, got.y, got.z]).toStrictEqual(want.at);
      expect([got.nx, got.ny, got.nz]).toStrictEqual(want.out);
    }
    expect(near).toBeGreaterThan(50);
  });

  test("find the nearest wall of every tree, at the point's own twin of it", () => {
    for (const steep of [true, false]) for (const [x, , z] of points(600)) {
      let best: WallHit = newWallHit(), from: PlacedTree | null = null;
      for (const t of WORLD) {
        const [lx, lz] = local(t, x, z), h = newWallHit();
        nearestWall(t.shape, lx, lz, steep, h);
        if (h.dist < best.dist) { best = h; from = t; }
      }
      const hit = LAYOUT.wall(x, z, steep, newWallHit());
      expect(hit.dist).toBe(best.dist);
      if (from === null) continue;
      const [lx, lz] = local(from, x, z);
      expect(hit.x).toBeCloseTo(best.x + x - lx, 6);
      expect(hit.z).toBeCloseTo(best.z + z - lz, 6);
      expect(hit.nx).toBe(best.nx);
      expect(hit.nz).toBe(best.nz);
    }
  });

  test("answer the same at every twin of a point round the world", () => {
    for (const [x, y, z] of points(200)) {
      for (const [dx, dz] of [[WORLD_SIZE, 0], [0, -WORLD_SIZE], [-WORLD_SIZE, WORLD_SIZE]] as const) {
        expect(LAYOUT.rise(x + dx, z + dz)).toBeCloseTo(LAYOUT.rise(x, z), 9);
        expect(LAYOUT.woodGap(x + dx, y, z + dz)).toBeCloseTo(LAYOUT.woodGap(x, y, z), 9);
        expect(LAYOUT.wall(x + dx, z + dz, false, newWallHit()).dist).toBeCloseTo(LAYOUT.wall(x, z, false, newWallHit()).dist, 9);
      }
    }
  });

  test("count a point exactly on the bark as outside the wood", () => {
    // a box at the origin, scale 1, its foot's soil set at 0: its corner (0.05, 0.2, 0.05) m is a vertex
    // of its mesh, so the bark is exactly there
    const box: PlacedTree = { i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(BOX, 1, 0) }, one = new TreeLayout([box]);
    const c = Math.fround(0.05) * METRE, top = Math.fround(0.2) * METRE;
    expect(Math.abs(one.woodGap(c, top, c))).toBe(0);
    expect(one.insideWood(c, top, c, 0)).toBe(false);
    expect(one.insideWood(c - 0.01, top - 0.01, c - 0.01, 0)).toBe(true);
  });

  test("take the first of two footprints a point stands on, each at no distance, as the layout lists them", () => {
    // two boxes 5 units apart, each 6.67 units from its middle to its faces: (2.5, 0) is on both
    const a: PlacedTree = { i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(BOX, 1, 0) }, b: PlacedTree = { ...a, i: 1, x: 5 };
    const own = (t: PlacedTree): WallHit => { const h = newWallHit(); nearestWall(t.shape, 2.5 - t.x, 0, false, h); return h; };
    const ha = own(a), hb = own(b);
    expect([ha.dist, hb.dist]).toStrictEqual([0, 0]);
    expect(ha.x + a.x).not.toBe(hb.x + b.x);
    for (const [first, second, want] of [[a, b, ha.x + a.x], [b, a, hb.x + b.x]] as const) {
      expect(new TreeLayout([first, second]).wall(2.5, 0, false, newWallHit()).x).toBe(want);
    }
  });

  test("take the first of two trees exactly as near, as the layout lists them", () => {
    // two boxes mirrored across x = 0, each 1 unit from the point at its middle: their -x and +x faces
    const a = 0.05 * METRE + 1, h = 0.1 * METRE;
    const west: PlacedTree = { i: 0, j: 0, x: -a, y: 0, z: 0, shape: standTree(BOX, 1, 0) }, east: PlacedTree = { ...west, i: 1, x: a };
    const pair = new TreeLayout([west, east]), w = newBarkHit(), e = newBarkHit();
    expect(barkNearest(west.shape, a, h, 0, Infinity, null, w).gap).toBe(barkNearest(east.shape, -a, h, 0, Infinity, null, e).gap);
    const hit = pair.woodNearest(0, h, 0, Infinity, null, newBarkHit());
    // the west box's +x face, and the way out of it
    expect(hit.x).toBeLessThan(0);
    expect(hit.nx).toBeCloseTo(1, 9);
    expect(hit.ny).toBeCloseTo(0, 9);
    expect(hit.nz).toBeCloseTo(0, 9);
  });
});

describe("the ground", () => {
  // at scale 1 (133.3 units a metre), unturned: the ramp's foot at (100, 50), rising 0.2 along +x from 2
  // to 12 cm out, and the box (10 cm square, 20 cm tall) at (300, 300)
  const stand = (shape: TreeShape, x: number, z: number): PlacedTree => ({ i: 0, j: 0, x, y: terrainHeight(x, z), z, shape });
  // 7 cm along the ramp, on its middle line: 1 cm high, 1.33 units over the ramp's foot
  const X = 100 + 0.07 * METRE, Z = 50, TOP = terrainHeight(100, 50) + 0.01 * METRE;
  let ramp: PlacedTree, box: PlacedTree, ground: Ground;
  beforeEach(() => {
    ramp = stand(standTree(RAMP, 1, 0), 100, 50);
    box = stand(standTree(BOX, 1, 0), 300, 300);
    ground = new Ground(new TreeLayout([ramp, box]));
  });

  test("stands a foot and rides the body on the ramp's walkable top, and the soil elsewhere", () => {
    // no stone there, so the ramp's top is what a foot stands on
    expect(ground.stones.stoneTop(X, Z)).toBeLessThan(TOP);
    expect(ground.stones.body(X, Z)).toBeLessThan(TOP);
    expect(ground.surface(X, Z)).toBeCloseTo(TOP, 6);
    expect(ground.body(X, Z)).toBeCloseTo(TOP, 6);
    // the box is wall, not floor: over it a foot stands on the soil
    expect(ground.trees.rise(300, 300)).toBe(0);
    expect(ground.surface(-800, -800)).toBe(Math.max(terrainHeight(-800, -800), ground.stones.stoneTop(-800, -800)));
  });

  test("meets the soil with no step where it lies lower than the tree's foot, the bark running on down into it", () => {
    // a ridge 11 units either side of its crest, flanks 0.3, where the soil 11 out on its +z side lies
    // below the ridge's foot; its bark runs on 1.33 units under the foot's soil
    const at0 = { x: -600, z: 0 }, y = terrainHeight(at0.x, at0.z), half = 11 / METRE;
    const ridge = { i: 0, j: 0, ...at0, y, shape: standTree(buildScan("ridge", ridgeMesh(-0.45, 0.45, half, 0.3, -0.01)), 1, 0) };
    const g = new Ground(new TreeLayout([ridge]));
    expect(terrainHeight(at0.x, at0.z + 11)).toBeLessThan(y - 0.02);
    // walked across it in steps of 0.05, the surface rises and falls by at most the flank's 0.3 a step
    // and the soil's own slope, never a step
    let prev = g.surface(at0.x, at0.z - 16), worst = 0;
    for (let z = -16 + 0.05; z <= 16; z += 0.05) {
      const s = g.surface(at0.x, at0.z + z), soil = Math.abs(terrainHeight(at0.x, at0.z + z) - terrainHeight(at0.x, at0.z + z - 0.05));
      worst = Math.max(worst, Math.abs(s - prev) - Math.max(0.3 * 0.05, soil));
      prev = s;
    }
    expect(worst).toBeLessThan(0.003);
  });

  test("holds a point inside under its surface, or in the wood", () => {
    expect(ground.inside(v(X, TOP - 0.01, Z), 0)).toBe(true);
    expect(ground.inside(v(X, TOP + 0.01, Z), 0)).toBe(false);
    // on the bare soil far from every tree, a point on the surface is not under it, nor one a whisker
    // under it when that whisker is allowed in
    const soil = Math.max(terrainHeight(-800, -800), ground.stones.stoneTop(-800, -800));
    expect(ground.inside(v(-800, soil, -800), 0)).toBe(false);
    expect(ground.inside(v(-800, soil - 0.25, -800), -0.25)).toBe(false);
    expect(ground.inside(v(-800, soil - 0.26, -800), -0.25)).toBe(true);
    expect(ground.inside(v(X, TOP + 0.01, Z), 0.02)).toBe(true);
    // the box is 26.7 units tall, its -x face 6.67 from its middle: 1 inside that face 20 up is in the
    // wood, and 1 outside it, or 30 up, is not
    const face = 300 - 0.05 * METRE;
    expect(ground.inside(v(face + 1, box.y + 20, 300), 0)).toBe(true);
    expect(ground.inside(v(face - 1, box.y + 20, 300), 0)).toBe(false);
    expect(ground.inside(v(face + 1, box.y + 30, 300), 0)).toBe(false);
  });

  test("measures bark clearance above the ramp's top or outside the wood, and none far from every tree", () => {
    // 0.5 over the ramp's top: its face lies 0.5 / sqrt(1 + 0.2^2) away across the slope
    expect(ground.barkClearance(v(X, TOP + 0.5, Z))).toBeCloseTo(0.5 / Math.hypot(1, 0.2), 4);
    // 0.25 under it, inside the ramp: the depth under the walkable top, less than any clearance across
    // the slope; 4 cm along, where the ramp stands 0.4 cm (0.53 units) over its foot, likewise
    expect(ground.barkClearance(v(X, TOP - 0.25, Z))).toBeCloseTo(-0.25, 4);
    const x4 = 100 + 0.04 * METRE, top4 = terrainHeight(100, 50) + 0.004 * METRE;
    expect(ground.barkClearance(v(x4, top4 - 0.25, Z))).toBeCloseTo(-0.25, 4);
    // 0.5 over the box's top, 26.67 up
    expect(ground.barkClearance(v(300, box.y + 0.2 * METRE + 0.5, 300))).toBeCloseTo(0.5, 4);
    expect(ground.barkClearance(v(-800, 1, -800))).toBe(Infinity);
  });

  test("reports NaN signed lower bound before any bark query and a valid 1-Lipschitz bound after", () => {
    const fresh = new TreeLayout([box]);
    const face = 300 - 0.05 * METRE;
    expect(Number.isNaN(fresh.woodSignedLower(face - 1, box.y + 10, 300))).toBe(true);
    expect(fresh.woodGap(face - 1, box.y + 10, 300)).toBeCloseTo(1, 6);
    expect(fresh.woodSignedLower(face - 1, box.y + 10.3, 300)).toBeCloseTo(0.7, 6);
    // A threshold query retains the same certified clearance without finding the strongest ball.
    expect(fresh.woodSignedLower(face - 1, box.y + 10.3, 300, 0.5)).toBeCloseTo(0.7, 6);
    expect(fresh.woodSignedLower(face - 1, box.y + 10.3, 300, 0.8)).toBeCloseTo(0.7, 6);
    // Fill past the 32-slot signedBalls ring so wrap-around and certified empty balls are exercised
    for (let k = 0; k < 36; k++) {
      expect(fresh.woodGap(face - 0.5 - k * 0.02, box.y + 1 + k * 0.4, 300)).toBeGreaterThan(0.4);
    }
    // Certified empty ball from a short-reach woodGapWithin outside bark still certifies insideWood false
    expect(fresh.woodGapWithin(face - 2.5, box.y + 10, 300, 0.5)).toBe(Infinity);
    expect(fresh.insideWood(face - 2.5, box.y + 10.1, 300, 0.01)).toBe(false);
    // Exact inside hit certifies a neighbouring interior point without re-searching
    expect(fresh.woodGap(face + 0.5, box.y + 10, 300)).toBeCloseTo(-0.5, 6);
    expect(fresh.insideWood(face + 0.5, box.y + 10.1, 300, 0)).toBe(true);
  });

  test("woodSegmentClear handles tall vertical reaches and long multi-step segments with and without cached balls", () => {
    const fresh = new TreeLayout([box]);
    const face = 300 - 0.05 * METRE;
    const reach = fresh.woodReach;
    // plan = 0 <= woodReach, but reach = gap + half > woodReach (skips mayHoldWood gate, still checks bark).
    expect(fresh.woodSegmentClear(face - 1, box.y + 1, 300, face - 1, box.y + 1 + 2 * reach + 2, 300, 0.2)).toBe(true);
    expect(fresh.woodSegmentClear(face - 0.05, box.y + 1, 300, face - 0.05, box.y + 1 + 2 * reach + 2, 300, 0.2)).toBe(false);
    // plan > woodReach without cached balls: traverses sub-segments and finishes with baseOutside false/true.
    const longSpan = reach * 1.2;
    expect(fresh.woodSegmentClear(face - 2, box.y + 10, 300 - longSpan * 0.5, face - 2, box.y + 10, 300 + longSpan * 0.5, 0.2, false)).toBe(true);
    expect(fresh.woodSegmentClear(face - 2, box.y + 10, 300 - longSpan * 0.5, face - 2, box.y + 10, 300 + longSpan * 0.5, 0.2, true)).toBe(true);
    // Pre-warm a wide certified-empty ball at midpoint so plan > woodReach short-circuits via clearWithin.
    const clearX = face - reach - 4;
    expect(fresh.woodGap(clearX, box.y + 10, 300)).toBe(Infinity);
    expect(fresh.woodSegmentClear(clearX, box.y + 10, 300 - longSpan * 0.5, clearX, box.y + 10, 300 + longSpan * 0.5, 0.2)).toBe(true);
  });
});
