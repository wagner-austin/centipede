/**
 * Where the fixed routes stand among the seeded trees (src/routes.ts, docs/plans/trees.md's route table,
 * revision 4): every route's start and body clear of every tree's walls, each route beside a tree or far
 * from all as it is for, and open, between and the crossing where their rules put them.
 */
import { describe, expect, test } from "vitest";
import { CHUNK } from "../src/chunks.js";
import { ROUTES } from "../src/routes.js";
import { ORIGIN_START } from "../src/start.js";
import { WALL_CLEARANCE } from "../src/steering.js";
import { wrapCoord } from "../src/terrain.js";
import { LOAD_MARGIN } from "../src/tree-field.js";
import { TreeLayout, placeTrees } from "../src/tree-layout.js";
import { newWallHit } from "../src/tree-shape.js";

describe("the routes among the trees", () => {
  test("start the head and its whole body clear of every tree's walls by more than the clearance the head keeps", () => {
    const layout = new TreeLayout(placeTrees(0, ORIGIN_START)), hit = newWallHit();
    for (const start of [ORIGIN_START, ...ROUTES.values()]) {
      // the body lies 13 back from the head along its heading
      for (let b = 0; b <= 13; b += 0.25) {
        const x = start.x - Math.sin(start.heading) * b, z = start.z - Math.cos(start.heading) * b;
        expect(layout.wall(x, z, false, hit).dist).toBeGreaterThan(WALL_CLEARANCE);
      }
    }
  });

  test("are told apart by what they are for: open floor far from every tree, the others beside one", () => {
    const layout = new TreeLayout(placeTrees(0, ORIGIN_START)), hit = newWallHit();
    const gap = (name: string): number => {
      const s = ROUTES.get(name);
      if (s === undefined) throw new Error(`no ${name}`);
      return layout.wall(s.x, s.z, false, hit).dist;
    };
    expect(gap("open")).toBe(Infinity);
    // crossing walks 20 off the bark; the foot route faces the bark from 5 off it, nearer at each step ahead
    expect(gap("crossing")).toBeGreaterThan(19);
    expect(gap("crossing")).toBeLessThan(21);
    expect(gap("foot")).toBeGreaterThan(WALL_CLEARANCE + 2);
    expect(gap("foot")).toBeLessThan(5.5);
    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("no foot route");
    const ahead = (d: number): number => layout.wall(foot.x + Math.sin(foot.heading) * d, foot.z + Math.cos(foot.heading) * d, false, hit).dist;
    for (const d of [1, 2, 3, 4]) expect(ahead(d)).toBeLessThan(ahead(d - 1));
    expect(ahead(6)).toBe(0);
    // between: the two nearest trees both stand inside the load margin, so both are drawn
    const between = ROUTES.get("between");
    if (between === undefined) throw new Error("no between route");
    const inReach = layout.trees.filter(t => Math.hypot(wrapCoord(t.x - between.x), wrapCoord(t.z - between.z)) - t.shape.footprint < LOAD_MARGIN);
    expect(inReach).toHaveLength(2);
  });

  test("stand where the plan's rules put them among the seeded trees: open farthest from every footprint, between on the two nearest's bisector", () => {
    const trees = placeTrees(0, ORIGIN_START);
    const clear = (x: number, z: number): number => Math.min(...trees.map(t => Math.hypot(wrapCoord(x - t.x), wrapCoord(z - t.z)) - t.shape.footprint));
    // open: the point of a 10-unit grid over the world farthest outside every trunk's footprint, "528
    // units clear" in the plan's route table (whole units: it is 528.0)
    let best = { x: NaN, z: NaN, clear: -Infinity };
    for (let x = -1000; x < 1000; x += 10) for (let z = -1000; z < 1000; z += 10) {
      const c = clear(x, z);
      if (c > best.clear) best = { x, z, clear: c };
    }
    const open = ROUTES.get("open"), between = ROUTES.get("between");
    if (open === undefined || between === undefined) throw new Error("no open or between route");
    expect([best.x, best.z, Math.floor(best.clear)]).toStrictEqual([open.x, open.z, 528]);
    // between: the two trees nearest it, "854 units apart" (whole units: 854.5), it on their
    // perpendicular bisector 60 off their line, heading straight for that line
    const [a, b] = [...trees].sort((p, q) => Math.hypot(wrapCoord(p.x - between.x), wrapCoord(p.z - between.z)) - Math.hypot(wrapCoord(q.x - between.x), wrapCoord(q.z - between.z)));
    if (a === undefined || b === undefined) throw new Error("fewer than two trees");
    const ax = wrapCoord(a.x - between.x), az = wrapCoord(a.z - between.z), bx = wrapCoord(b.x - between.x), bz = wrapCoord(b.z - between.z);
    expect(Math.floor(Math.hypot(bx - ax, bz - az))).toBe(854);
    // the route's place is given to a tenth, so it lies within 0.071 (half a tenth's diagonal) of the
    // bisector's point, and its distances to the two feet differ by at most twice that
    expect(Math.abs(Math.hypot(ax, az) - Math.hypot(bx, bz))).toBeLessThan(0.142);
    const across = Math.abs(ax * bz - az * bx) / Math.hypot(bx - ax, bz - az);
    expect(Math.abs(across - 60)).toBeLessThan(0.071);
    // the heading points at the line's middle
    const mid = Math.atan2((ax + bx) / 2, (az + bz) / 2);
    expect(Math.abs(Math.atan2(Math.sin(mid - between.heading), Math.cos(mid - between.heading)))).toBeLessThan(0.01);
  });

  test("stand the crossing where its rule puts it: on a chunk edge, 20 off the bark to a tenth, heading along the bark toward -z", () => {
    const layout = new TreeLayout(placeTrees(0, ORIGIN_START)), hit = newWallHit(), crossing = ROUTES.get("crossing");
    if (crossing === undefined) throw new Error("no crossing route");
    const gap = (x: number, z: number): number => layout.wall(x, z, false, hit).dist;
    expect(crossing.z).toBe(150);
    expect(crossing.z % CHUNK).toBe(0);
    // the tenth between x 230 and 260 on that edge whose gap is nearest 20
    let best = { x: NaN, off: Infinity };
    for (let t = 2300; t <= 2600; t++) {
      const off = Math.abs(gap(t / 10, crossing.z) - 20);
      if (off < best.off) best = { x: t / 10, off };
    }
    expect(crossing.x).toBe(best.x);
    // the gap changes no faster than the point moves (tree-shape.ts, nearestWall), so a tenth's step
    // changes it by at most 0.1 and the nearest tenth lies within half that of 20
    expect(best.off).toBeLessThanOrEqual(0.05);
    // square to the way from the wall to the head, to a thousandth of a radian, and toward -z
    layout.wall(crossing.x, crossing.z, false, hit);
    expect(Math.abs(hit.nx * Math.sin(crossing.heading) + hit.nz * Math.cos(crossing.heading))).toBeLessThan(0.001);
    expect(Math.cos(crossing.heading)).toBeLessThan(0);
  });
});
