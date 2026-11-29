/**
 * The trunk repair (scripts/trunk-repair.ts) on small meshes worked by hand: welding by exact position,
 * dropping triangles doubled back on their own corners in each of the six orders three corners take,
 * which triangle pairs cross and which only touch, the hash's pairs matching every pair checked by
 * trianglesCross over generated soups, a corner moved to its neighbours' mean, an edge walked twice,
 * and a repair that relaxes a crossing away in exactly as many passes as it allows against one that
 * needs one more.
 */
import { describe, expect, test } from "vitest";
import { RELAX_PASSES, crossings, dropBackToBack, relax, repairTrunk, requireManifold, trianglesCross, weld } from "../../scripts/trunk-repair.js";
import type { TrunkMesh } from "../../src/tree-scan.js";
import { held } from "../../src/util.js";
import { seededRandom } from "../../src/world/random.js";

const f32 = (...v: number[]): Float32Array => Float32Array.from(v);
const u32 = (...v: number[]): Uint32Array => Uint32Array.from(v);
const ids = (n: number): Uint32Array => Uint32Array.from({ length: n }, (_, k) => k);
const mesh = (positions: Float32Array, indices: Uint32Array): TrunkMesh =>
  ({ positions, normals: new Float32Array(positions.length), uvs: new Float32Array((positions.length / 3) * 2), indices });

// a triangle in the plane z = 0 with its centroid at the origin, and one in the plane x = 0 with its
// centroid there too: the second's edge from (0, 0.02, -0.01) to (0, -0.01, 0.02) meets z = 0 a third
// of the way along, at (0, 0.01, 0), where x + y = 0.01 is inside the first's hypotenuse x + y = 0.02
const FLAT = [-0.02, -0.02, 0, 0.04, -0.02, 0, -0.02, 0.04, 0];
const UPRIGHT = [0, -0.01, -0.01, 0, 0.02, -0.01, 0, -0.01, 0.02];
// a closed tetrahedron wound outward: each edge walked once each way
const TETRA = { positions: f32(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), indices: u32(0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3) };

describe("welding", () => {
  test("numbers each position in the order it first appears, -0 the same as 0", () => {
    expect([...weld(f32(0, 0, 0, 1, 0, 0, 0, 0, 0, -0, 0, 0, 1, 0, 0))]).toStrictEqual([0, 1, 0, 0, 1]);
  });
});

describe("dropping doubled faces", () => {
  test("drops each triangle wound against a kept one on its corners, in every order of three corners", () => {
    // 012, 120 and 201 run one way round and are kept; 021 meets 012, 210 meets 201 and 102 meets 120
    const all = u32(0, 1, 2, 1, 2, 0, 2, 0, 1, 0, 2, 1, 2, 1, 0, 1, 0, 2), w = ids(3);
    expect([...dropBackToBack(all, w)]).toStrictEqual([]);
    expect([...dropBackToBack(all.slice(0, 15), w)]).toStrictEqual([1, 2, 0]);
    // the second 021 finds 012's list emptied by the first, and takes 120 instead
    expect([...dropBackToBack(u32(0, 1, 2, 0, 2, 1, 1, 2, 0, 0, 2, 1), w)]).toStrictEqual([]);
  });

  test("keeps two triangles wound alike on the same corners, each to pair with one wound against it, and compares corners welded", () => {
    expect([...dropBackToBack(u32(0, 1, 3, 0, 1, 3), ids(4))]).toStrictEqual([0, 1, 3, 0, 1, 3]);
    expect([...dropBackToBack(u32(0, 1, 3, 0, 1, 3, 0, 3, 1, 0, 3, 1), ids(4))]).toStrictEqual([]);
    // vertex 3 sits where vertex 0 does, so 3 2 1 is 0 1 2 wound the other way
    expect([...dropBackToBack(u32(0, 1, 2, 3, 2, 1), u32(0, 1, 2, 0))]).toStrictEqual([]);
  });
});

describe("crossing", () => {
  // triangles 1 to 3 are the upright one with its corners turned, so each of its edges in turn is the
  // one through the flat one; 4 shares the flat one's first corner from its own vertex and rises from
  // it along y = -0.02; 5 stands on the flat one's inside at the origin, its edge from (0, 0, 0) to
  // (0, 0, 0.03) also lying along the upright one's plane, where the upright one's edge meets it at
  // (0, 0, 0.01); 6 hangs from the origin below; 7 is the upright one moved a unit along x
  const positions = f32(
    ...FLAT, ...UPRIGHT,
    -0.02, -0.02, 0, -0.02, -0.02, 0.03, 0.01, -0.02, 0.03,
    0, 0, 0, 0, 0, 0.03, 0.01, 0, 0.03,
    0.01, 0, -0.03, 0, 0, 0, 0, 0, -0.03,
    ...UPRIGHT.map((v, k) => (k % 3 === 0 ? v + 1 : v)),
  );
  const indices = u32(0, 1, 2, 3, 4, 5, 4, 5, 3, 5, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17), w = weld(positions);
  const crosses = (t: number, u: number): boolean => trianglesCross(positions, indices, w, t, u);

  test("finds the upright triangle through the flat one by whichever of its edges, and none that only touch", () => {
    expect([1, 2, 3].flatMap(u => [crosses(0, u), crosses(u, 0)])).toStrictEqual([true, true, true, true, true, true]);
    expect([4, 5, 6, 7].flatMap(u => [crosses(0, u), crosses(u, 0)])).toStrictEqual([false, false, false, false, false, false, false, false]);
    expect([crosses(1, 5), crosses(5, 1)]).toStrictEqual([false, false]);
    expect(() => crosses(2, 2)).toThrow("TRUNK_REPAIR: triangle 2 is checked against itself");
    // moved 0.0175 along y, the upright triangle's edge from (0, 0.02, -0.01) to (0, -0.01, 0.02) meets
    // z = 0 at y = 0.0275, past the flat one's hypotenuse, and only its edge back from (0, -0.01, 0.02)
    // to (0, -0.01, -0.01) meets it inside, at y = 0.0075; wound the other way that edge runs up through
    // z = 0 instead of down, so each winding finds the crossing from one side of the plane alone
    const shifted = f32(...FLAT, ...UPRIGHT.map((v, k) => (k % 3 === 1 ? v + 0.0175 : v))), sw = weld(shifted);
    expect([u32(0, 1, 2, 3, 4, 5), u32(0, 1, 2, 3, 5, 4)].map(ix => trianglesCross(shifted, ix, sw, 0, 1))).toStrictEqual([true, true]);
    // the three turns of the upright triangle lie on one another, in one plane, so they do not cross
    expect(crossings(mesh(positions, indices), w)).toStrictEqual([[0, 1], [0, 2], [0, 3]]);
  });

  test("finds through the bark hash exactly the pairs checking every pair finds, over generated soups", () => {
    const rand = seededRandom(1128);
    for (let soup = 0; soup < 20; soup++) {
      // each triangle's first corner anywhere in a 0.1 cube, its others within 0.015 of it along each axis
      const n = 40, pts = new Float32Array(9 * n);
      for (let t = 0; t < n; t++) {
        const base = [0.1 * rand(), 0.1 * rand(), 0.1 * rand()];
        for (let q = 0; q < 9; q++) { const a = q % 3; pts[9 * t + q] = held(base[a], a, base.length) + (q < 3 ? 0 : 0.03 * (rand() - 0.5)); }
      }
      const ix = ids(3 * n), wx = weld(pts), every: number[][] = [];
      for (let t = 0; t < n; t++) for (let u = t + 1; u < n; u++) if (trianglesCross(pts, ix, wx, t, u)) every.push([t, u]);
      expect(crossings(mesh(pts, ix), wx)).toStrictEqual(every);
    }
  });
});

describe("relaxing", () => {
  test("moves each corner of the pairs to the mean of the corners it shares an edge with, read before any move", () => {
    // a fan of four triangles round a centre at (0, 0, 1), its rim the unit points on the axes 1 to 4,
    // the last triangle drawn from vertex 5, a seam copy of the centre. The pair (0, 1) holds the centre
    // and rim points 1, 2 and 3: the centre moves to the rim's mean, the origin, its copy with it, and
    // each of those rim points to the mean of the centre and its two rim neighbours, (0, 0, 1/3); rim
    // point 4 is in no triangle of the pair and stays
    const given = [0, 0, 1, 1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0, 0, 0, 1];
    const positions = f32(...given), indices = u32(0, 1, 2, 0, 2, 3, 0, 3, 4, 5, 4, 1), third = Math.fround(1 / 3);
    expect([...relax(positions, indices, weld(positions), [[0, 1]])]).toStrictEqual([0, 0, 0, 0, 0, third, 0, 0, third, 0, 0, third, 0, -1, 0, 0, 0, 0]);
    expect([...positions]).toStrictEqual(given);
  });
});

describe("requiring one shell", () => {
  test("refuses an edge walked the same way twice, naming it by its corners' position numbers", () => {
    // the tetrahedron and its first face again: its edge 0 to 2 is walked a second time by the last triangle
    expect(() => requireManifold(u32(...TETRA.indices, 0, 2, 1), ids(4))).toThrow("TRUNK_REPAIR: the edge from position 0 to 2 is walked twice");
  });
});

describe("repairing a trunk", () => {
  test("ships a closed shell as it is, drops a face doubled back on it, and refuses one doubled alike", () => {
    const tetra = mesh(TETRA.positions, TETRA.indices);
    expect(repairTrunk(tetra)).toStrictEqual(tetra);
    // 3 2 1 pairs with the latest kept 1 2 3, the one added, and the tetrahedron's own stays
    expect(repairTrunk({ ...tetra, indices: u32(...TETRA.indices, 1, 2, 3, 3, 2, 1) })).toStrictEqual(tetra);
    expect(repairTrunk({ ...tetra, indices: u32(...TETRA.indices, 3, 2, 1) })).toStrictEqual({ ...tetra, indices: u32(0, 2, 1, 0, 1, 3, 0, 3, 2) });
    expect(() => repairTrunk({ ...tetra, indices: u32(...TETRA.indices, 1, 2, 3) })).toThrow("TRUNK_REPAIR: the edge from position 1 to 2 is walked twice");
  });

  // the upright triangle moved `gap` along y, its centroid (0, gap, 0) and its edge's crossing point
  // (0, 0.01 + gap, 0), inside the flat one for every gap here. Relaxing a lone triangle moves each
  // corner to the mean of the other two, which is the triangle shrunk about its centroid by -1/2, so
  // after p passes each corner lies at c + (-1/2)^p (v - c); halving the gap shrinks the picture the
  // same as one pass, so each halving takes one pass more
  const apart = (gap: number): { given: Float32Array; after: (p: number) => Float32Array } => {
    const moved = UPRIGHT.map((v, k) => (k % 3 === 1 ? v + gap : v)), centre = [[0, 0, 0], [0, gap, 0]];
    return {
      given: f32(...FLAT, ...moved),
      after: (p: number): Float32Array => f32(...[...FLAT, ...moved].map((v, q) => {
        const tri = Math.floor(q / 9), a = q % 3, mid = held(centre[tri], tri, centre.length), c = held(mid[a], a, mid.length);
        return c + (-1 / 2) ** p * (v - c);
      })),
    };
  };
  const passesFor = (gap: number): number => {
    const { after } = apart(gap);
    let p = 0;
    while (trianglesCross(after(p), ids(6), weld(after(p)), 0, 1)) p++;
    return p;
  };

  test("relaxes two crossing triangles apart in as many passes as the closed form takes, eight at most", () => {
    expect([0.005, 0.0025, 0.005 / 32, 0.005 / 64].map(passesFor)).toStrictEqual([3, 4, 8, 9]);
    for (const gap of [0.005, 0.005 / 32]) {
      const { given, after } = apart(gap), out = repairTrunk(mesh(given, ids(6)));
      // each pass rounds the corners to float32, 2^-24 of the 0.04 they span, some 2.4e-9 a pass
      [...after(passesFor(gap))].forEach((v, q) => { expect(held(out.positions[q], q, out.positions.length)).toBeCloseTo(v, 7); });
    }
    expect(() => repairTrunk(mesh(apart(0.005 / 64).given, ids(6)))).toThrow("TRUNK_REPAIR: 1 pairs of triangles still cross after 8 passes, the first 0 and 1");
    expect(RELAX_PASSES).toBe(8);
  });

  test("refuses two triangles crossing about one centroid, which relaxing only shrinks into each other", () => {
    expect(() => repairTrunk(mesh(f32(...FLAT, ...UPRIGHT), ids(6)))).toThrow("TRUNK_REPAIR: 1 pairs of triangles still cross after 8 passes, the first 0 and 1");
  });
});
