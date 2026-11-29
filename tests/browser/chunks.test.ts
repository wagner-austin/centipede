/**
 * Laying out the world's chunks: in every world, nothing is put on the starting body or just ahead of
 * it, except the two low stones set there on purpose, so a new game always starts clear. Checked as a
 * property over generated worlds, for each chunk the start runs through.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CHUNK, ChunkField, START_STONES } from "../../src/chunks.js";
import { Ground } from "../../src/ground.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START, fromStart, startGap } from "../../src/start.js";
import { CLEARANCE, WALL_CLEARANCE } from "../../src/steering.js";
import { TreeLayout, placeTrees } from "../../src/tree-layout.js";
import { newWallHit } from "../../src/tree-shape.js";
import { fnv1a32 } from "../../src/world/hash.js";
import { seededRandom } from "../../src/world/random.js";

/** The ground of the world drawn from `seed`, its trees included, as the game builds it. */
const worldGround = (seed: number): Ground => new Ground(new TreeLayout(placeTrees(seed, ORIGIN_START)));

const WORLDS = 6;
/** The chunks the start (x = 0, z from 1 back to -12) runs through: either side of x = 0, either side of z = 0. */
const START_CHUNKS = [[-1, -1], [-1, 0], [0, -1], [0, 0]] as const;
const GAP = 2 * CLEARANCE + 0.25;

describe("the chunks round the start", () => {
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
        if (steep < o.r + CLEARANCE + WALL_CLEARANCE + 2) near++;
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
    // every chunk over the start tree's whole footprint (its foot at (0, 165), 235 across) and round it
    for (let i = -12; i <= 12; i++) for (let j = -4; j <= 18; j++) {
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
});
