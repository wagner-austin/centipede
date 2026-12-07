/**
 * Deep membership (board task 389b1076): which side of the closed shell a point with no bark within
 * HASH_CELL is on, read from its column's crossings (src/tree-shape.ts columnCrossings, read by
 * src/bark-nearest.ts deepInWood). The edge rule worked by hand and against the point moved off the
 * edge's line; a box's crossings worked by hand where its column lines lie on its edges and corners;
 * and the shipped scans against a brute-force winding number over every triangle.
 */
import { describe, expect, test } from "vitest";
import { barkColumnReach, barkGap, barkNearest, deepInWood, newBarkHit } from "../src/bark-nearest.js";
import { tableSlot } from "../src/int-table.js";
import { SCANS, TreeLayout } from "../src/tree-layout.js";
import { HASH_CELL, METRE, buildScan, columnKey, edgeSide, fromScan, standTree, type ScanModel } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { SCALE, boxMesh, f32Step, tree, triangles } from "./tree-fixtures.js";

/** A column's crossing heights, ascending; none for a column the table does not hold. */
function heightsOf(m: ScanModel, i: number, k: number): number[] {
  const slot = tableSlot(m.crossings, columnKey(i, k));
  if (slot === -1) return [];
  const out: number[] = [];
  const { start, end } = m.crossings, heights = m.heights;
  for (let n = held(start[slot], slot, start.length); n < held(end[slot], slot, end.length); n++) out.push(held(heights[n], n, heights.length));
  return out;
}

/**
 * The generalized winding number of the scan's shell about (u, h, v), every triangle's solid angle
 * summed (Van Oosterom and Strackee, IEEE Trans. Biomed. Eng. 30(2), 1983): 1 inside a closed shell
 * wound counter-clockwise from outside, 0 outside it.
 */
function winding(m: ScanModel, u: number, h: number, v: number): number {
  let sum = 0;
  for (let t = 0; t < m.corners.length; t += 9) {
    const q = (c: number, a: number): number => held(m.corners[t + c * 3 + a], t + c * 3 + a, m.corners.length) - (a === 0 ? u : a === 1 ? h : v);
    const ax = q(0, 0), ay = q(0, 1), az = q(0, 2), bx = q(1, 0), by = q(1, 1), bz = q(1, 2), cx = q(2, 0), cy = q(2, 1), cz = q(2, 2);
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const ab = ax * bx + ay * by + az * bz, ac = ax * cx + ay * cy + az * cz, bc = bx * cx + by * cy + bz * cz;
    sum += 2 * Math.atan2(det, la * lb * lc + ab * lc + ac * lb + bc * la);
  }
  return sum / (4 * Math.PI);
}

describe("an edge's side of an upright line", () => {
  test("is the line's side of the edge as it runs, and on the edge the side of the line moved by (e, e^2)", () => {
    // the edge (0, 0) to (1, 0): (0.5, 1) on its left, (0.5, -1) on its right; run back, the other way
    expect([edgeSide(0, 0, 1, 0, 0.5, 1), edgeSide(0, 0, 1, 0, 0.5, -1), edgeSide(1, 0, 0, 0, 0.5, 1)]).toStrictEqual([1, -1, -1]);
    // on it, (0.5, 0) moved to (0.5 + e, e^2) is above it: on its left, and on the right of it run back
    expect([edgeSide(0, 0, 1, 0, 0.5, 0), edgeSide(1, 0, 0, 0, 0.5, 0)]).toStrictEqual([1, -1]);
    // on the edge (0, 0) to (0, 1), (0, 0.5) moved to (e, 0.5 + e^2) is on its right; its own end too
    expect([edgeSide(0, 0, 0, 1, 0, 0.5), edgeSide(0, 1, 0, 0, 0, 0.5), edgeSide(0, 0, 0, 1, 0, 0)]).toStrictEqual([-1, 1, -1]);
    // an edge upright in plan has no side
    expect(edgeSide(0.3, 0.7, 0.3, 0.7, 0.3, 0.7)).toBe(0);
    expect(edgeSide(0.3, 0.7, 0.3, 0.7, 1, 2)).toBe(0);
  });

  test("is the same edge's either way it runs, and the side of the line moved by a small (d, d^2), over generated integer corners", () => {
    // integer corners in [-4, 4] are exact, and d = 1e-3 moves the line off any edge through it while
    // leaving every other line's side alone (an integer edge's line misses an integer point by 1/12 at least)
    const rng = seededRandom(41), n = (): number => Math.floor(rng() * 9) - 4, d = 1e-3;
    let on = 0;
    for (let c = 0; c < 3000; c++) {
      const au = n(), av = n(), bu = n(), bv = n(), pu = n(), pv = n();
      const side = edgeSide(au, av, bu, bv, pu, pv);
      if (au === bu && av === bv) { expect(side).toBe(0); continue; }
      expect(edgeSide(bu, bv, au, av, pu, pv)).toBe(-side);
      const o = (bu - au) * (pv + d * d - av) - (bv - av) * (pu + d - au);
      expect(side).toBe(Math.sign(o));
      if ((bu - au) * (pv - av) === (bv - av) * (pu - au)) on++;
    }
    // of the 3000, some 1 in 17 lie on their edge's line, where the tie rule decides
    expect(on).toBeGreaterThan(100);
  });

  test("is the same edge's either way it runs where rounding decides it, over generated float corners and lines a rounding off them", () => {
    // a line set on the edge in doubles lies a rounding off it, where the turn worked from one end alone
    // can read the same sign from both ends
    const rng = seededRandom(47), f = (au: number, av: number, bu: number, bv: number, pu: number, pv: number): number => (bu - au) * (pv - av) - (bv - av) * (pu - au);
    let split = 0;
    for (let c = 0; c < 20000; c++) {
      const au = rng() * 2 - 1, av = rng() * 2 - 1, bu = rng() * 2 - 1, bv = rng() * 2 - 1, t = rng();
      const pu = au + t * (bu - au), pv = av + t * (bv - av);
      expect(edgeSide(bu, bv, au, av, pu, pv)).toBe(-edgeSide(au, av, bu, bv, pu, pv));
      if (Math.sign(f(au, av, bu, bv, pu, pv)) !== -Math.sign(f(bu, bv, au, av, pu, pv))) split++;
    }
    // the cases one end's turn alone would split, many of the 20000
    expect(split).toBeGreaterThan(1000);
  });
});

describe("a layout's wood gap", () => {
  test("reads a point deep in a raised tree's wood by its height over that tree's foot", () => {
    // the mushroom at SCALE (560 units to its scan metre) stood 100 up: its post, scan y -0.01 to 0.15,
    // runs world y 94.4 to 184, and 28 from each side at its axis, past the 11.2 searched. 40 over the
    // foot is deep in the post (0.2 m half-width, > HASH_CELL = 0.1 m); 180 is 80 over the foot (0.143 m,
    // > HASH_CELL from every face), and 20 is 80 under it, outside
    const wide = buildScan("wide", boxMesh(-0.2, 0.2, -0.01, 0.4, -0.2, 0.2));
    const t = { ...tree(standTree(wide, SCALE, 0)), y: 100 }, layout = new TreeLayout([t]);
    expect(t.shape.k).toBeCloseTo(560, 9);
    expect([layout.woodGap(0, 180, 0), layout.woodGap(0, 20, 0)]).toStrictEqual([-Infinity, Infinity]);
  });
});

describe("a scan's crossings", () => {
  test("of the box are its floor and top in each column whose line, moved by (e, e^2), passes through it, its edges' and corners' too", () => {
    // a box [-2.5 HASH_CELL, 2.5 HASH_CELL] across in float32: its columns run -3 to 2, whose float32
    // middles at -3 and 2 are its sides exactly, and its faces' diagonals run along u = v, through the
    // middles of the columns (c, c). A line moved by (e, e^2) goes in at -3 and out at 2, so the 5 x 5
    // columns -3 to 1 cross the floor (-0.01) and the top (0.2), once each, and the rest nothing
    const half = 2.5 * HASH_CELL, spanBox = buildScan("span", boxMesh(-half, half, -0.01, 0.2, -half, half));
    expect([...new Set(Array.from({ length: spanBox.columns.length / 2 }, (_, c) => held(spanBox.columns[2 * c], 2 * c, spanBox.columns.length)))].sort((a, b) => a - b))
      .toStrictEqual([-3, -2, -1, 0, 1, 2].map(i => Math.fround((i + 0.5) * HASH_CELL)));
    expect(Math.fround(2.5 * HASH_CELL)).toBe(Math.fround(half));
    for (let i = -3; i <= 2; i++) for (let k = -3; k <= 2; k++) {
      expect(heightsOf(spanBox, i, k)).toStrictEqual(i < 2 && k < 2 ? [Math.fround(-0.01), Math.fround(0.2)] : []);
    }
    // the table holds only those 25 columns, each two heights
    expect(spanBox.heights.length).toBe(50);
    expect(spanBox.crossings.keys.filter(key => key !== -1).length).toBe(25);
  });

  test("of a sloping triangle are its plane's height on the line", () => {
    // the plane through (0, 0, 0), (4 HASH_CELL, 0.2, 0) and (0, 0.4, 4 HASH_CELL): over the middles of
    // columns (0, 0), (2, 0), (0, 2) and (1, 1) it stands 0.075, 0.175, 0.275 and 0.225; (2, 2) is past it
    const s = 4 * HASH_CELL, m = buildScan("slope", triangles([[0, 0, 0], [s, 0.2, 0], [0, 0.4, s]]));
    const one = (i: number, k: number): number => { const h = heightsOf(m, i, k); expect(h.length).toBe(1); return held(h[0], 0, h.length); };
    expect(one(0, 0)).toBeCloseTo(0.075, 7);
    expect(one(2, 0)).toBeCloseTo(0.175, 7);
    expect(one(0, 2)).toBeCloseTo(0.275, 7);
    expect(one(1, 1)).toBeCloseTo(0.225, 7);
    expect(heightsOf(m, 2, 2)).toStrictEqual([]);
  });

  test("hold nothing of a triangle whose corners stand on one upright line, which no other line meets", () => {
    const m = buildScan("upright", triangles([[0.013, 0, 0.007], [0.013, 0.05, 0.007], [0.013, 0.1, 0.007]]));
    expect([m.heights.length, m.crossings.keys.filter(key => key !== -1).length]).toStrictEqual([0, 0]);
  });

  test("leave a point at a crossing's own height on the bark, the crossing not above it", () => {
    // at a scale of one unit to the scan metre a height is read as given: a box covering column (0, 0) at
    // its top's own float32 height has only the floor under it, and a float32 below that, the top over it
    const half = 2.5 * HASH_CELL, spanBox = buildScan("span", boxMesh(-half, half, -0.01, 0.2, -half, half));
    const s = standTree(spanBox, 1 / METRE, 0), u = Math.fround(0.5 * HASH_CELL), top = Math.fround(0.2);
    expect(s.k).toBe(1);
    expect([deepInWood(s, u, top, u), deepInWood(s, u, f32Step(top, -1), u)]).toStrictEqual([false, true]);
  });

  test("of each shipped scan read deep points as a brute-force winding number over every triangle does, at any scale and turn", () => {
    const rng = seededRandom(43), hit = newBarkHit();
    const cores: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
      island_tree_01: [-0.15, 0.20, 0.10, 0.85, -0.40, 0.00],
      island_tree_02: [-0.08, 0.00, 0.10, 0.32, 0.06, 0.16],
      island_tree_03: [-0.25, 0.25, 0.05, 0.35, 0.05, 0.35],
      quiver_tree_01: [-0.04, 0.08, 0.08, 0.50, -0.10, 0.04],
    };
    for (const m of SCANS) {
      const box = cores[m.id] ?? [-0.2, 0.2, 0.1, 0.5, -0.2, 0.2];
      const slender = m.id === "quiver_tree_01" || m.id === "island_tree_03";
      let deep = 0, inside = 0;
      for (let c = 0; c < 2000 && !(inside > 35 && deep - inside > 35); c++) {
        // draw from the core until >35 deep-inside points are checked, then from the wider box
        // until >35 deep-outside points are checked too
        const core = inside <= 35;
        const u = core ? box[0] + rng() * (box[1] - box[0]) : rng() - 0.5;
        const h = core ? box[2] + rng() * (box[3] - box[2]) : m.lo[1] + rng() * 0.64;
        const v = core ? box[4] + rng() * (box[5] - box[4]) : rng() - 0.5;
        const s = standTree(m, 1 + rng() * 4, rng() * 2 * Math.PI), w = fromScan(s, u, h, v, { x: 0, y: 0, z: 0 });
        const nearGap = barkNearest(s, w.x, w.y, w.z, Infinity, null, hit).gap;
        if (!slender ? nearGap !== Infinity : Math.abs(nearGap) <= barkColumnReach(s, w.x, w.z)) continue;
        deep++;
        const wind = winding(m, u, h, v), within = Math.round(wind);
        // the shell is closed, so the number is whole, to the sum's rounding
        expect(Math.abs(wind - within)).toBeLessThan(1e-6);
        expect(deepInWood(s, w.x, w.y, w.z)).toBe(within === 1);
        if (nearGap === Infinity) expect(barkGap(s, w.x, w.y, w.z)).toBe(within === 1 ? -Infinity : Infinity);
        if (within === 1) inside++;
      }
      // both sides read, many times each
      expect(inside).toBeGreaterThan(30);
      expect(deep - inside).toBeGreaterThan(30);
    }
  });
});
