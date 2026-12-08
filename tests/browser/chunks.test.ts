/**
 * Laying out the world's chunks: in every world, nothing is put on the starting body or just ahead of
 * it, except the two low stones set there on purpose, so a new game always starts clear. Checked as a
 * property over generated worlds, for each chunk the start runs through.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CHUNK, ChunkField, FREE_GRID, START_STONES, STONE_TREE_GAP, TUFT_TREE_GAP } from "../../src/chunks.js";
import { GRAVEL_FAR, fadeGravel } from "../../src/gravel-detail.js";
import { Ground } from "../../src/ground.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START, fromStart, startGap } from "../../src/start.js";
import { CLEARANCE, WALL_CLEARANCE } from "../../src/steering.js";
import { TreeLayout, placeTrees } from "../../src/tree-layout.js";
import { METRE, newWallHit, standTree } from "../../src/tree-shape.js";
import { fnv1a32 } from "../../src/world/hash.js";
import { seededRandom } from "../../src/world/random.js";
import { box, ramp } from "../tree-fixtures.js";

/** The ground of the world drawn from `seed`, its trees included, as the game builds it. */
const worldGround = (seed: number): Ground => new Ground(new TreeLayout(placeTrees(seed, ORIGIN_START)));

const WORLDS = 6;
/** The chunks the start (x = 0, z from 1 back to -12) runs through: either side of x = 0, either side of z = 0. */
const START_CHUNKS = [[-1, -1], [-1, 0], [0, -1], [0, 0]] as const;
const GAP = 2 * CLEARANCE + 0.25;

describe("the chunks round the start", () => {
  test("keeps built geometry and obstacle envelopes independent across worlds sharing templates", () => {
    const make = (): ChunkField => new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, worldGround(0), ORIGIN_START);
    const first = make(), second = make();
    const a = first.build(0, 0), b = second.build(0, 0);
    const left = a.group.children[0], right = b.group.children[0];
    if (!(left instanceof THREE.Mesh) || !(right instanceof THREE.Mesh)) throw new Error("chunk rock mesh missing");
    const expected = Array.from(right.geometry.getAttribute("position").array);
    const envelopes = b.obstacles.map(o => Array.from(o.env));
    expect(expected.length).toBeGreaterThan(0);
    expect(envelopes.length).toBeGreaterThan(0);
    first.update(0, 0); first.work();
    second.update(0, 0); second.work();
    const stoneA = a.stones[0]?.record, stoneB = b.stones[0]?.record;
    if (!stoneA || !stoneB) throw new Error("chunk stone placement missing");
    const top = Array.from(stoneB.top), body = Array.from(stoneB.body);
    expect(top.length).toBeGreaterThan(0);
    expect(body.length).toBeGreaterThan(0);
    left.geometry.getAttribute("position").setX(0, 9999);
    for (const o of a.obstacles) o.env.fill(9999);
    stoneA.top.fill(9999); stoneA.body.fill(9999);
    first.update(1000, 1000);
    expect(first.chunks.size).toBe(0);
    expect(Array.from(right.geometry.getAttribute("position").array)).toStrictEqual(expected);
    expect(b.obstacles.map(o => Array.from(o.env))).toStrictEqual(envelopes);
    expect(Array.from(stoneB.top)).toStrictEqual(top);
    expect(Array.from(stoneB.body)).toStrictEqual(body);
    const thirdField = make(), third = thirdField.build(0, 0), fresh = third.group.children[0];
    if (!(fresh instanceof THREE.Mesh)) throw new Error("chunk rock mesh missing");
    expect(Array.from(fresh.geometry.getAttribute("position").array)).toStrictEqual(expected);
    expect(third.obstacles.map(o => Array.from(o.env))).toStrictEqual(envelopes);
    thirdField.update(0, 0); thirdField.work();
    const stoneC = third.stones[0]?.record;
    if (!stoneC) throw new Error("chunk stone placement missing");
    expect(Array.from(stoneC.top)).toStrictEqual(top);
    expect(Array.from(stoneC.body)).toStrictEqual(body);
  });

  test("hold nothing on the starting body in any generated world, and the two start stones in every one", () => {
    const next = seededRandom(17);
    for (let w = 0; w < WORLDS; w++) {
      const seed = Math.floor(next() * 0x100000000);
      const field = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), seed, worldGround(seed), ORIGIN_START);
      const placed: [number, number][] = [];
      for (const [ci, cj] of START_CHUNKS) {
        const plan = field.plan(ci, cj);
        expect([plan.ox, plan.oz]).toStrictEqual([ci * CHUNK, cj * CHUNK]);
        for (const o of plan.obstacles) {
          expect(fromStart(plan.ox + o.u, plan.oz + o.v)).toBeGreaterThanOrEqual(o.r + GAP / 2 + 0.4);
        }
        for (const s of plan.stones) {
          const x = plan.ox + s.u, z = plan.oz + s.v;
          const meant = START_STONES.some(([sx, sz]) => Math.abs(sx - x) < 1e-9 && Math.abs(sz - z) < 1e-9);
          if (meant) placed.push([x, z]);
          else expect(fromStart(x, z)).toBeGreaterThanOrEqual(s.r + 0.45);
        }
      }
      expect(placed.length).toBe(START_STONES.length);
    }
  });

  test("hold nothing on a route's starting body when the game starts there", () => {
    for (const start of ROUTES.values()) {
      const field = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, worldGround(0), start), gap = startGap(start);
      // the chunks the body (1 ahead of the head to 12 behind) runs through, and one more each way
      const ci = Math.floor(start.x / CHUNK), cj = Math.floor(start.z / CHUNK);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const plan = field.plan(i, j);
        for (const o of plan.obstacles) expect(gap(plan.ox + o.u, plan.oz + o.v)).toBeGreaterThanOrEqual(o.r + GAP / 2 + 0.4);
        for (const s of plan.stones) expect(gap(plan.ox + s.u, plan.oz + s.v)).toBeGreaterThanOrEqual(s.r + 0.45);
      }
    }
  });

  test("stand every boulder and stem off a tree's walls by a way the head can pass, and off its bark altogether", () => {
    const ground = worldGround(0), field = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, ground, ORIGIN_START);
    const hit = newWallHit();
    let near = 0;
    // a band of chunks across the start's tree (its foot at 0, 165) and out past its footprint (235)
    for (let i = -14; i <= 14; i++) for (let j = 0; j <= 30; j += 2) {
      const plan = field.plan(i, j);
      for (const o of plan.obstacles) {
        const x = plan.ox + o.u, z = plan.oz + o.v, steep = ground.trees.wall(x, z, true, hit).dist;
        // between it and the wall: its clearance and the wall's, and the 0.25 two boulders leave spare
        expect(steep).toBeGreaterThanOrEqual(o.r + CLEARANCE + WALL_CLEARANCE + 0.25 - 1e-9);
        expect(ground.trees.wall(x, z, false, hit).dist).toBeGreaterThanOrEqual(o.r + GAP / 2 - 1e-9);
        // closer than gap + clearance + WALL_CLEARANCE (proves wallGap = gap - clearance + WALL_CLEARANCE)
        if (steep < o.r + CLEARANCE + WALL_CLEARANCE + 0.25 + 1.0) near++;
      }
    }
    // some stand close to that limit, so the rule is what holds them off
    expect(near).toBeGreaterThan(0);
  });

  test("hold, where a tree covers part of a chunk, no more on each unit of its free floor than open floor holds", () => {
    const ground = worldGround(0), field = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, ground, ORIGIN_START);
    const bare = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, new Ground(new TreeLayout([])), ORIGIN_START);
    const hit = newWallHit();
    const sum = { part: { free: 0, rocks: 0, stems: 0, stones: 0 }, open: { free: 0, rocks: 0, stems: 0, stones: 0 } };
    let identical = 0;
    // chunks round every tree's footprint (each sapling footprint is 19 to 30 units, covering several
    // chunks each) and open chunks between them
    const seen = new Set<string>();
    const chunks: [number, number][] = [];
    for (const t of ground.trees.trees) {
      const ci = Math.floor(t.x / CHUNK), cj = Math.floor(t.z / CHUNK);
      for (let i = ci - 3; i <= ci + 3; i++) for (let j = cj - 3; j <= cj + 3; j++) {
        const key = `${i},${j}`;
        if (!seen.has(key)) { seen.add(key); chunks.push([i, j]); }
      }
    }
    for (const [i, j] of chunks) {
      const plan = field.plan(i, j);
      // its free share, read finer: a 50 by 50 grid of points outside every tree's bark
      let clear = 0;
      for (let a = 0; a < 50; a++) for (let b = 0; b < 50; b++) if (ground.trees.wall(plan.ox + (a + 0.5) / 2, plan.oz + (b + 0.5) / 2, false, hit).dist > 0) clear++;
      expect(Math.abs(plan.free - clear / 2500)).toBeLessThan(0.1);
      // the chunk draws its boulder count first: 3 to 5, from its own generator; it keeps its free share of them
      const drawn = 3 + Math.floor(seededRandom(fnv1a32(`chunk:${(i + 80) % 80}:${(j + 80) % 80}`))() * 3);
      expect(plan.obstacles.filter(o => o.kind === "rock").length).toBeLessThanOrEqual(Math.round(drawn * plan.free));
      if (ground.trees.wall(plan.ox + CHUNK / 2, plan.oz + CHUNK / 2, false, hit).dist > CHUNK) {
        // a chunk no tree comes near is laid out as in a world with no trees
        const b = bare.plan(i, j);
        expect([plan.free, plan.obstacles, plan.stones, plan.tufts]).toStrictEqual([1, b.obstacles, b.stones, b.tufts]);
        identical++;
      }
      const into = plan.free === 1 ? sum.open : plan.free > 0.15 && plan.free < 0.85 ? sum.part : null;
      if (into === null) continue;
      into.free += plan.free;
      into.rocks += plan.obstacles.filter(o => o.kind === "rock").length;
      into.stems += plan.seedlings.length;
      into.stones += plan.stones.length;
    }
    expect(identical).toBeGreaterThan(50);
    expect(sum.part.free).toBeGreaterThan(10);
    // each unit of free floor in a partly covered chunk holds no more than a quarter over what open floor holds
    for (const k of ["rocks", "stems", "stones"] as const) {
      expect(sum.part[k] / sum.part.free, k).toBeLessThan(1.25 * (sum.open[k] / sum.open.free));
    }
  });

  test("differ from world to world, and are the same each time for one world", () => {
    // on open ground, so what differs is the chunks' own draws and not where a tree stands
    const open = (): Ground => new Ground(new TreeLayout([]));
    const a = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 1, open(), ORIGIN_START);
    const b = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 2, open(), ORIGIN_START);
    const layout = (f: ChunkField): number[] => f.plan(3, 4).obstacles.flatMap(o => [o.u, o.v, o.r]);
    expect(layout(a)).toStrictEqual(layout(a));
    expect(layout(a)).not.toStrictEqual(layout(b));
  });

  test("keeps open chunk counts in range, excludes stones and tufts from bark, counts walkable bark in freeShare, limits gravel and shifts solid stones", () => {
    const hit = newWallHit();
    // 1) Open chunks span expected boulder (3..5), seedling (2..4) and stone (8..12) counts, plus START_STONES
    const openGround = new Ground(new TreeLayout([]));
    const openField = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, openGround, ORIGIN_START);
    let maxRocks = 0, maxStems = 0, maxStones = 0;
    for (let ci = 2; ci <= 8; ci++) for (let cj = 2; cj <= 6; cj++) {
      const p = openField.plan(ci, cj);
      maxRocks = Math.max(maxRocks, p.obstacles.filter(o => o.kind === "rock").length);
      maxStems = Math.max(maxStems, p.seedlings.length);
      maxStones = Math.max(maxStones, p.stones.length);
    }
    expect([maxRocks, maxStems, maxStones]).toStrictEqual([5, 4, 12]);
    expect(openField.plan(0, 0).stones.length).toBeGreaterThanOrEqual(START_STONES.length + 8);

    // 2) Walkable root inside chunk (2, 2): free < 1 (all bark counted), stones/tufts kept off bark,
    //    and boulders allowed closer than r + wallGap and r + GAP * 2 while staying >= r + GAP / 2
    const rootScale = 1.5, rk = rootScale * METRE;
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 50 + 2, y: 0, z: 50 + 12, shape: standTree(ramp(), rootScale, 0) }]);
    const rootField = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, new Ground(rootTrees), ORIGIN_START);
    const rootPlan = rootField.plan(2, 2);
    // freeShare counts walkable bark (wallOnly=false), strictly lower than counting steep walls only
    let wallOnlyFree = 0;
    for (let i = 0; i < FREE_GRID; i++) for (let j = 0; j < FREE_GRID; j++) {
      if (rootTrees.wall(rootPlan.ox + ((i + 0.5) * CHUNK) / FREE_GRID, rootPlan.oz + ((j + 0.5) * CHUNK) / FREE_GRID, true, hit).dist > 0) wallOnlyFree++;
    }
    expect(rootPlan.free).toBeLessThan(wallOnlyFree / (FREE_GRID * FREE_GRID));
    expect(rootPlan.free).toBeGreaterThan(0.2);
    expect(rootPlan.stones.length).toBeGreaterThan(0);
    expect(rootPlan.tufts.length).toBeGreaterThan(0);
    for (const s of rootPlan.stones) expect(rootTrees.wall(rootPlan.ox + s.u, rootPlan.oz + s.v, false, hit).dist).toBeGreaterThanOrEqual(s.r + STONE_TREE_GAP - 1e-9);
    for (const t of rootPlan.tufts) expect(rootTrees.wall(rootPlan.ox + t.x, rootPlan.oz + t.z, false, hit).dist).toBeGreaterThanOrEqual(t.r + TUFT_TREE_GAP - 1e-9);

    // scan seeds on a low-root chunk to confirm boulders sit between r + GAP/2 and r + min(wallGap, GAP*2)
    let nearRootRock = 0;
    const wallGap = GAP - CLEARANCE + WALL_CLEARANCE;
    for (let seed = 0; seed < 40 && nearRootRock === 0; seed++) {
      const f = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), seed, new Ground(rootTrees), ORIGIN_START);
      for (const o of f.plan(2, 2).obstacles) {
        const x = 50 + o.u, z = 50 + o.v;
        const barkDist = rootTrees.wall(x, z, false, hit).dist;
        const wallDist = rootTrees.wall(x, z, true, hit).dist;
        expect(barkDist).toBeGreaterThanOrEqual(o.r + GAP / 2 - 1e-9);
        if (barkDist < o.r + Math.min(wallGap, GAP * 2) - 0.05 && wallDist >= o.r + wallGap) nearRootRock++;
      }
    }
    expect(nearRootRock).toBeGreaterThan(0);
    // also confirm stone & tuft exclusion against a steep box trunk
    const boxTrees = new TreeLayout([{ i: 0, j: 0, x: 50 + 4, y: 0, z: 50 + 4, shape: standTree(box(), 0.8, 0) }]);
    const boxPlan = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, new Ground(boxTrees), ORIGIN_START).plan(2, 2);
    expect(boxPlan.stones.length).toBeGreaterThan(0);
    expect(boxPlan.tufts.length).toBeGreaterThan(0);
    for (const s of boxPlan.stones) expect(boxTrees.wall(boxPlan.ox + s.u, boxPlan.oz + s.v, false, hit).dist).toBeGreaterThanOrEqual(s.r + STONE_TREE_GAP - 1e-9);
    for (const t of boxPlan.tufts) expect(boxTrees.wall(boxPlan.ox + t.x, boxPlan.oz + t.z, false, hit).dist).toBeGreaterThanOrEqual(t.r + TUFT_TREE_GAP - 1e-9);
    expect(rk).toBeGreaterThan(0);

    // 3) Built chunk wires limitGravel on its grit InstancedMesh and shifts solidified stones in ground.stones
    const buildScene = new THREE.Scene();
    const buildGround = new Ground(new TreeLayout([]));
    const buildField = new ChunkField(buildScene, [], CLEARANCE, new THREE.Texture(), 0, buildGround, ORIGIN_START);
    buildField.fill(0, 0);
    const built = buildField.chunks.get("0,0");
    if (!built) throw new Error("chunk 0,0 missing");
    const grit = built.group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.material instanceof THREE.MeshStandardMaterial && c.material.onBeforeCompile === fadeGravel,
    );
    if (!grit) throw new Error("grit instanced mesh missing");
    const fullCount = grit.count;
    const farCam = new THREE.PerspectiveCamera();
    farCam.position.set(CHUNK * 2 + GRAVEL_FAR + 50, 5, 0);
    farCam.updateMatrixWorld(true);
    built.group.updateMatrixWorld(true);
    const emptyGeo = new THREE.BufferGeometry();
    const emptyMat = new THREE.MeshBasicMaterial();
    const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
    grit.onBeforeRender(renderer, buildScene, farCam, emptyGeo, emptyMat, built.group);
    expect(grit.count).toBe(0);
    farCam.position.set(1, 5, 1);
    farCam.updateMatrixWorld(true);
    grit.onBeforeRender(renderer, buildScene, farCam, emptyGeo, emptyMat, built.group);
    expect(grit.count).toBe(fullCount);
    emptyGeo.dispose();
    emptyMat.dispose();
    renderer.dispose();

    // fill(0, 0) solidified chunk 0,0's stones; shift moves them inside ground.stones
    const solid = built.stones.find(s => s.record !== null);
    if (!solid) throw new Error("no solidified stone");
    const sx = solid.x, sz = solid.z;
    expect(buildGround.stones.stoneAt(sx, sz)).not.toBeNull();
    buildField.shift(CHUNK, 0);
    expect(buildGround.stones.stoneAt(sx, sz)).toBeNull();
    expect(buildGround.stones.stoneAt(sx + CHUNK, sz)).not.toBeNull();
  });

  test("builds chunks incrementally across stages identically to build(), and cancels mid-build cleanly on unload or shift", () => {
    const makeField = (): ChunkField => new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 0, new Ground(new TreeLayout([])), ORIGIN_START);
    const rng = seededRandom(819);

    // 1) Over 6 generated chunk indices, incremental work() matches synchronous build(ci, cj) bit for bit
    for (let k = 0; k < 6; k++) {
      const ci = Math.floor(rng() * 12) - 6;
      const cj = Math.floor(rng() * 12) - 6;
      const syncField = makeField(), incField = makeField();
      const syncChunk = syncField.build(ci, cj);
      incField.update(ci * CHUNK + 1, cj * CHUNK + 1);
      // 5 stages (Plan -> Rocks -> Seedlings -> Grass -> LitterAndGrit) before chunk (ci, cj) commits
      for (let step = 0; step < 4; step++) {
        expect(incField.work()).toBe(true);
        expect(incField.chunks.has(`${ci},${cj}`)).toBe(false);
      }
      expect(incField.work()).toBe(true);
      const incChunk = incField.chunks.get(`${ci},${cj}`);
      if (!incChunk) throw new Error(`incremental chunk ${ci},${cj} missing after 5 stages`);
      const syncRock = syncChunk.group.children[0], incRock = incChunk.group.children[0];
      if (!(syncRock instanceof THREE.Mesh) || !(incRock instanceof THREE.Mesh)) throw new Error("rock mesh missing");
      expect(Array.from(incRock.geometry.getAttribute("position").array))
        .toStrictEqual(Array.from(syncRock.geometry.getAttribute("position").array));
      expect(incChunk.obstacles.map(o => [o.kind, o.x, o.y, o.z, o.r, Array.from(o.env)]))
        .toStrictEqual(syncChunk.obstacles.map(o => [o.kind, o.x, o.y, o.z, o.r, Array.from(o.env)]));
      expect(incChunk.stones.map(s => [s.shape, s.x, s.y, s.z]))
        .toStrictEqual(syncChunk.stones.map(s => [s.shape, s.x, s.y, s.z]));
      expect(incChunk.tufts).toStrictEqual(syncChunk.tufts);
      expect(incChunk.group.children.length).toBe(syncChunk.group.children.length);
    }

    // 2) Moving out of VIEW + 1 cancels an in-progress build cleanly
    const dropField = makeField();
    dropField.update(0, 0);
    expect(dropField.work()).toBe(true);
    expect(dropField.work()).toBe(true);
    expect(dropField.chunks.size).toBe(0);
    dropField.update(1000, 1000);
    expect(dropField.chunks.size).toBe(0);

    // 3) World wrap (shift) cancels an in-progress build cleanly
    const shiftField = makeField();
    shiftField.update(0, 0);
    expect(shiftField.work()).toBe(true);
    shiftField.shift(CHUNK, 0);
    expect(shiftField.chunks.size).toBe(0);

    // 4) Queue re-ordering mid-build still commits the in-progress chunk cleanly
    const reorderField = makeField();
    reorderField.update(0, 0);
    expect(reorderField.work()).toBe(true);
    reorderField.update(CHUNK, 0);
    for (let step = 0; step < 4; step++) expect(reorderField.work()).toBe(true);
    expect(reorderField.chunks.has("0,0")).toBe(true);

    // 5) Stale chunks unload at most one per update() call to avoid multi-chunk GC bursts, while fill() drains all
    const staggerField = makeField();
    staggerField.build(0, 0);
    staggerField.build(1, 0);
    staggerField.build(2, 0);
    staggerField.update(1000, 1000);
    expect(staggerField.chunks.size).toBe(2);
    staggerField.update(1000, 1000);
    expect(staggerField.chunks.size).toBe(1);
    staggerField.update(1000, 1000);
    expect(staggerField.chunks.size).toBe(0);
    // Steady-state same-cell update does nothing once stale chunks are drained
    staggerField.update(1000, 1000);
    expect(staggerField.chunks.size).toBe(0);
    // fill() drains multiple stale chunks synchronously
    staggerField.build(0, 0);
    staggerField.build(1, 0);
    staggerField.fill(1000, 1000);
    expect(staggerField.chunks.has("0,0")).toBe(false);
    expect(staggerField.chunks.has("1,0")).toBe(false);
  });
});
