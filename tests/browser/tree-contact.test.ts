/** The eight-route traversal aggregate; independent oracle fixtures live beside this file. */
import { describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { WALL_CLEARANCE } from "../../src/steering.js";
import { newWallHit } from "../../src/tree-shape.js";
import { BARK_TOLERANCE, BarkOracle, bugPoints } from "./bark-oracle.js";
import { disposeGames, makeGame } from "./page.js";
import { SWEEP } from "./tree-contact-starts.js";

const DT = 1 / 60;
/** Each walk's length, in the centipede's own seconds. */
const WALK = 60;
/** A planted foot counts as beside bark within this of it (docs/plans/trees.md, Traversal (revision 4)). */
const BESIDE = 2;

describe("walking past trees", () => {
  test("plants its feet beside the bark of several trees and sides, and keeps every point out of the bark and every leg out of the ground", async () => {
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
          for (const n of oracle.nearest(leg.foot, 2, -Infinity)) if (n.distance <= BESIDE) near = { solid: n.solid, x: leg.foot.x, z: leg.foot.z };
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
      await disposeGames();
    }
    expect(inside.slice(0, 20)).toStrictEqual([]);
    expect(beside).toBeGreaterThanOrEqual(300);
    expect(sides.size).toBeGreaterThanOrEqual(3);
    expect(travel).toBeGreaterThanOrEqual(400);
  }, 900_000);
});
