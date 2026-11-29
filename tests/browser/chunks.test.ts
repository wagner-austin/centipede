/**
 * Laying out the world's chunks: in every world, nothing is put on the starting body or just ahead of
 * it, except the two low stones set there on purpose, so a new game always starts clear. Checked as a
 * property over generated worlds, for each chunk the start runs through.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CHUNK, ChunkField, START_STONES } from "../../src/chunks.js";
import { fromStart } from "../../src/start.js";
import { CLEARANCE } from "../../src/steering.js";
import { seededRandom } from "../../src/world/random.js";

const WORLDS = 6;
/** The chunks the start (x = 0, z from 1 back to -12) runs through: either side of x = 0, either side of z = 0. */
const START_CHUNKS = [[-1, -1], [-1, 0], [0, -1], [0, 0]] as const;
const GAP = 2 * CLEARANCE + 0.25;

describe("the chunks round the start", () => {
  test("hold nothing on the starting body in any generated world, and the two start stones in every one", () => {
    const next = seededRandom(17);
    for (let w = 0; w < WORLDS; w++) {
      const seed = Math.floor(next() * 0x100000000);
      const field = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), seed);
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

  test("differ from world to world, and are the same each time for one world", () => {
    const a = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 1);
    const b = new ChunkField(new THREE.Scene(), [], CLEARANCE, new THREE.Texture(), 2);
    const layout = (f: ChunkField): number[] => f.plan(3, 4).obstacles.flatMap(o => [o.u, o.v, o.r]);
    expect(layout(a)).toStrictEqual(layout(a));
    expect(layout(a)).not.toStrictEqual(layout(b));
  });
});
