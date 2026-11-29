/**
 * A scan's contact grid (src/tree-shape.ts buildScan) at its own rules' edges: the grid a square round
 * the low bark and its margin, worked from each triangle's corners; each triangle's normal by its
 * winding; a box's bark and walls exactly over its footprint; and each wall rule (the cap, the slope to
 * a neighbour, the rise inside a cell, bark at the soil) met exactly by geometry built to stand on it,
 * one float32 either side.
 */
import { describe, expect, test } from "vitest";
import { NONE } from "../src/grid.js";
import type { TrunkMesh } from "../src/tree-scan.js";
import { CONTACT_CAP, GRID_RES, HASH_BIAS, HASH_REACH, ROOT_SLOPE_MAX, buildScan, hashKey, type ScanModel } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { ANCHOR, box, boxMesh, cellOf, f32Step, isBark, isWall, mergeMeshes, ridgeMesh, triangles } from "./tree-fixtures.js";

describe("a scan's grid", () => {
  test("is a square round the low bark and its 6 cm margin, in 2 mm cells, its reach its farthest corner, and its bounds and hash columns its triangle's, over generated triangles", () => {
    // corners within 5 cm of the foot in plan: a triangle spans up to six hash columns along each axis,
    // and its grid stays some 110 cells a side, so the 200 scans build in 2.5 s, not the 12 s that corners
    // 20 cm out took, and every mutant of buildScan runs them
    const rng = seededRandom(17);
    for (let c = 0; c < 200; c++) {
      const corner = (): [number, number, number] => [rng() * 0.1 - 0.05, rng() * 0.06 - 0.01, rng() * 0.1 - 0.05];
      const tri = [corner(), corner(), corner()], m = buildScan("one", triangles(tri));
      // the corners as the mesh holds them, float32
      const f = tri.map(p => p.map(v => Math.fround(v))), axis = (a: number): number[] => f.map(p => held(p[a], a, p.length));
      const xz = [...axis(0), ...axis(2)], ox = Math.min(...xz) - 0.06;
      expect([m.ox, m.oz]).toStrictEqual([ox, ox]);
      const n = Math.ceil((Math.max(...xz) + 0.06 - ox) / 0.002), side = ox + n * 0.002;
      expect(m.n).toBe(n);
      // the grid's corners are (ox, ox), (side, ox), (ox, side) and (side, side)
      expect(m.ground).toBe(Math.max(Math.hypot(ox, ox), Math.hypot(side, ox), Math.hypot(side, side)));
      expect(m.lo).toStrictEqual([0, 1, 2].map(a => Math.min(...axis(a))));
      expect(m.hi).toStrictEqual([0, 1, 2].map(a => Math.max(...axis(a))));
      // one column of 2 cm hash cubes for each pair of cubes along x and z that the triangle's box spans,
      // at its middle
      const cube = (a: number, f: (...q: number[]) => number): number => Math.floor(f(...axis(a)) / 0.02), want: number[] = [];
      for (let i = cube(0, Math.min); i <= cube(0, Math.max); i++) for (let k = cube(2, Math.min); k <= cube(2, Math.max); k++) want.push(Math.fround((i + 0.5) * 0.02), Math.fround((k + 0.5) * 0.02));
      expect([...m.columns]).toStrictEqual(want);
    }
  });

  test("leaves out a triangle that starts at CONTACT_CAP, and takes in one starting a float32 under it", () => {
    const far = (y: number): [number, number, number][] => [[0.5, y, 0.5], [0.6, y, 0.5], [0.5, y, 0.6]];
    const alone = buildScan("alone", triangles(ANCHOR)), atCap = buildScan("cap", triangles(ANCHOR, far(CONTACT_CAP)));
    expect([atCap.ox, atCap.n]).toStrictEqual([alone.ox, alone.n]);
    expect(buildScan("under", triangles(ANCHOR, far(f32Step(CONTACT_CAP, -1)))).n).toBeGreaterThan(alone.n);
  });

  test("gives each triangle its unit normal by its winding, and a triangle with no area none", () => {
    // the box's faces are wound counter-clockwise seen from outside: each triangle's corners share its
    // face's coordinate, and its normal points out of the box along that axis (its middle 0, 0.095, 0)
    const BOX = box(), { positions, indices } = BOX.mesh, MIDDLE = [0, 0.095, 0];
    // corner q of triangle t, x y z
    const corner = (t: number, q: number): number[] => {
      const k = t * 3 + q, v = held(indices[k], k, indices.length) * 3;
      return [0, 1, 2].map(a => held(positions[v + a], v + a, positions.length));
    };
    for (let t = 0; t < indices.length / 3; t++) {
      const first = corner(t, 0), c = [first, corner(t, 1), corner(t, 2)];
      const axis = [0, 1, 2].find(a => c.every(p => held(p[a], a, p.length) === held(first[a], a, first.length)));
      if (axis === undefined) throw new Error(`triangle ${t} lies on no face`);
      const want = [0, 0, 0];
      want[axis] = Math.sign(held(first[axis], axis, first.length) - held(MIDDLE[axis], axis, MIDDLE.length));
      // + 0 reads a -0 as 0
      expect([0, 1, 2].map(a => held(BOX.normals[t * 3 + a], t * 3 + a, BOX.normals.length) + 0)).toStrictEqual(want);
    }
    const point = buildScan("point", triangles(ANCHOR, [[0.1, 0, 0.1], [0.1, 0, 0.1], [0.1, 0, 0.1]]));
    expect([...point.normals.subarray(3, 6)]).toStrictEqual([0, 0, 0]);
  });

  test("makes bark and wall exactly the cells whose squares meet a box's footprint", () => {
    // the anchor sets the grid's corner, so the boxes' sides lie inside cells, not on the lines between
    // them (where the low bark's least corner stands when it sets the grid, and an edge ending on a line
    // touches the cell beyond it too)
    for (const [x0, x1, z0, z1] of [[-0.0503, 0.0497, -0.0499, 0.0511], [0.0131, 0.0713, -0.0325, 0.0071]] as const) {
      const m = buildScan("box", mergeMeshes(triangles(ANCHOR), boxMesh(x0, x1, -0.01, 0.2, z0, z1)));
      const cell = (v: number, o: number): number => Math.floor((Math.fround(v) - o) / GRID_RES);
      let inside = 0;
      for (let k = 0; k < m.n * m.n; k++) {
        const i = k % m.n, j = Math.floor(k / m.n);
        const under = i >= cell(x0, m.ox) && i <= cell(x1, m.ox) && j >= cell(z0, m.oz) && j <= cell(z1, m.oz);
        expect([isBark(m, k), isWall(m, k)]).toStrictEqual([under, under]);
        if (under) inside++;
      }
      expect(inside).toBeGreaterThan(200);
    }
  });
});

describe("a scan's walls at their rules' edges", () => {
  test("count bark standing exactly at CONTACT_CAP as floor, and a float32 above it as wall", () => {
    // a ridge along x, its flanks rising at 0.3 (under ROOT_SLOPE_MAX) from the soil 25 cm either side to
    // its crest at 0.3 x 0.25 = 0.075 m: the crest's corners stand exactly at the cap
    const mesh = ridgeMesh(-0.1, 0.1, 0.25, 0.3, -0.01);
    expect([held(mesh.positions[13], 13, mesh.positions.length), held(mesh.positions[16], 16, mesh.positions.length)]).toStrictEqual([CONTACT_CAP, CONTACT_CAP]);
    const level = buildScan("crest", mesh), k = cellOf(level, 0.0013, 0);
    expect(isWall(level, k)).toBe(false);
    expect(held(level.floor[k], k, level.floor.length)).toBeGreaterThan(CONTACT_CAP - 0.001);
    const raised = Float32Array.from(mesh.positions);
    raised[13] = f32Step(CONTACT_CAP, 1);
    raised[16] = f32Step(CONTACT_CAP, 1);
    const over = buildScan("over", { ...mesh, positions: raised });
    expect(isWall(over, cellOf(over, 0.0013, 0))).toBe(true);
  });

  test("count a rise of exactly ROOT_SLOPE_MAX over a cell to the soil beside it as floor, and a float32 more as wall", () => {
    // a level plate from x 0.5 mm, that rise high (0.36 x 2 mm, as a float32), the cell holding its edge
    // the first whose centre it covers, the bare soil's cell before it
    const rise = Math.fround(ROOT_SLOPE_MAX * GRID_RES);
    const plate = (y: number): ScanModel => buildScan("step", mergeMeshes(triangles(ANCHOR), boxMesh(0.0005, 0.05, -0.01, y, -0.05, 0.05)));
    const level = plate(rise), k = cellOf(level, 0.0005, 0);
    expect(held(level.floor[k - 1], k - 1, level.floor.length)).toBe(NONE);
    expect(held(level.floor[k], k, level.floor.length)).toBe(rise);
    const over = plate(f32Step(rise, 1));
    expect(isWall(over, cellOf(over, 0.0005, 0))).toBe(true);
  });

  test("count that rise as floor and a float32 more as wall on each of a plate's four sides, along x and along z", () => {
    // a level plate over x and z from 0.5 mm to 49.5 mm: the cells holding its edges are the first and
    // last whose centres it covers (each 1 mm in from a cell's side, and cells 2 mm wide), soil beyond
    const rise = Math.fround(ROOT_SLOPE_MAX * GRID_RES);
    const plate = (y: number): ScanModel => buildScan("plate", mergeMeshes(triangles(ANCHOR), boxMesh(0.0005, 0.0495, -0.01, y, 0.0005, 0.0495)));
    const sides = [[0.0005, 0.025], [0.0495, 0.025], [0.025, 0.0005], [0.025, 0.0495]] as const;
    const level = plate(rise), over = plate(f32Step(rise, 1));
    for (const [x, z] of sides) {
      const k = cellOf(level, x, z);
      // a wall is no floor
      const w = cellOf(over, x, z);
      expect([held(level.floor[k], k, level.floor.length), isWall(level, k), isWall(over, w), held(over.floor[w], w, over.floor.length)]).toStrictEqual([rise, false, true, NONE]);
    }
  });

  test("count bark rising exactly ROOT_SLOPE_MAX over half a cell's diagonal inside it as no wall, and a float32 more as wall", () => {
    // a fin standing upright in the soil at x 1.3 mm, its top at z 0 that high: it covers no centre, so
    // only its edges mark the cell
    const rise = Math.fround(ROOT_SLOPE_MAX * GRID_RES * Math.SQRT1_2);
    const fin = (top: number): ScanModel => buildScan("fin", triangles(ANCHOR, [[0.0013, 0, -0.01], [0.0013, 0, 0.01], [0.0013, top, 0]]));
    const level = fin(rise), k = cellOf(level, 0.0013, 0);
    expect([isBark(level, k), isWall(level, k)]).toStrictEqual([true, false]);
    const over = fin(f32Step(rise, 1));
    expect([isBark(over, k), isWall(over, k)]).toStrictEqual([true, true]);
  });

  test("count bark lying exactly at the soil as no bark", () => {
    const m = buildScan("soil", triangles(ANCHOR)), k = cellOf(m, -0.297, -0.297);
    // its centre is covered, at height 0
    expect(held(m.floor[k], k, m.floor.length)).toBe(0);
    expect(isBark(m, k)).toBe(false);
  });
});

describe("a scan's triangle hash", () => {
  test("keys each cube by its three indices as the digits, base 1024, of one integer under 2^30, each offset by 512", () => {
    expect(HASH_BIAS).toBe(512);
    // 512 1024^2 + 512 1024 + 512, the cube at the foot
    expect(hashKey(0, 0, 0)).toBe(537_395_712);
    expect(hashKey(-512, -512, -512)).toBe(0);
    expect(hashKey(511, 511, 511)).toBe(2 ** 30 - 1);
    expect(hashKey(1, 0, 0) - hashKey(0, 0, 0)).toBe(1024 ** 2);
    expect(hashKey(0, 1, 0) - hashKey(0, 0, 0)).toBe(1024);
    expect(hashKey(0, 0, 1) - hashKey(0, 0, 0)).toBe(1);
  });

  test("takes a mesh reaching to just under 10.22 m of its foot either way, a cube inside the keys' range, and refuses one reaching a float32 past it", () => {
    expect(HASH_REACH).toBe(10.22);
    // a small triangle high above the soil, its first corner at x (or z) = edge, beside the anchor that
    // gives the grid its low bark
    const far = (x: number, z: number): TrunkMesh => triangles(ANCHOR, [[x, 1, z], [x * 0.9999, 1, z * 0.9999], [x, 1.001, z]]);
    // 10.22 as a float32 lies just past it (10.2200003), so the float32 before that is the edge, and the
    // next one out lies past it, either way of the foot
    expect(Math.fround(10.22)).toBeGreaterThan(10.22);
    const edge = f32Step(10.22, -1), refused = /^TREE_SCAN_TOO_LARGE: far reaches past 10\.22 m of its foot$/;
    expect(edge).toBeLessThan(10.22);
    // how far a built scan reaches from its foot along x (0) or z (2): its farthest corner that way
    const reach = (m: ScanModel, axis: 0 | 2): number => Math.max(-m.lo[axis], m.hi[axis]);
    for (const e of [edge, -edge]) {
      expect(reach(buildScan("far", far(e, 0)), 0)).toBe(edge);
      expect(reach(buildScan("far", far(0, e)), 2)).toBe(edge);
      expect(Math.abs(f32Step(e, 1))).toBeGreaterThanOrEqual(10.22);
      expect(() => buildScan("far", far(f32Step(e, 1), 0))).toThrow(refused);
      expect(() => buildScan("far", far(0, f32Step(e, 1)))).toThrow(refused);
    }
  });
});
