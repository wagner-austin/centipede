/**
 * Welding a trunk's corners and closing its cut (src/tree-scan.ts's weld and closeCut, board task
 * 389b1076), on cones worked by hand: open at the bottom, every side wound outward, so the cut's loop
 * runs anticlockwise seen from above (from +y, as three.js's ShapeUtils reads the plan (x, z)). A closed
 * trunk walks every edge once each way, its floor faces down under its lowest corner, and its skirt
 * stands straight down from the cut; a loop running the other way, or not round in plan, branched, or
 * crossing itself in plan, is refused by name.
 */
import { describe, expect, test } from "vitest";
import { closeCut, weld, type TrunkMesh } from "../src/tree-scan.js";
import { held } from "../src/util.js";

/**
 * Cones over loops of corners ([x, y, z], anticlockwise from above), each side the triangle from the
 * next corner to this one and up to its apex, so the cut's edge runs from the next corner to this one
 * and the floor walks the loop's order. Each vertex v has normal (v, 0, 0) and texture coordinates
 * (v, -v), so a copy shows whose it is.
 */
function cones(...shapes: readonly { loop: readonly (readonly number[])[]; apex: readonly number[] }[]): TrunkMesh {
  const pts: number[] = [], ix: number[] = [];
  for (const { loop, apex } of shapes) {
    const first = pts.length / 3;
    for (const c of loop) pts.push(...c);
    pts.push(...apex);
    loop.forEach((_, q) => ix.push(first + ((q + 1) % loop.length), first + q, first + loop.length));
  }
  const n = pts.length / 3;
  return {
    positions: Float32Array.from(pts),
    normals: Float32Array.from({ length: 3 * n }, (_, q) => (q % 3 === 0 ? q / 3 : 0)),
    uvs: Float32Array.from({ length: 2 * n }, (_, q) => (q % 2 === 0 ? q / 2 : -(q - 1) / 2)),
    indices: Uint32Array.from(ix),
  };
}

const SQUARE = [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] as const;
const OVER = [0.5, 1, 0.5] as const;

/** The directed edges of a mesh that no triangle walks back, by welded corners, and the most times any edge is walked. */
function openEdges(m: TrunkMesh): { open: string[]; most: number } {
  const w = weld(m.positions), walked = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const start = held(m.indices[t + k], t + k, m.indices.length);
    const startLabel = held(w[start], start, w.length);
    const end = held(m.indices[t + ((k + 1) % 3)], t + ((k + 1) % 3), m.indices.length);
    const e = `${startLabel} ${held(w[end], end, w.length)}`;
    walked.set(e, (walked.get(e) ?? 0) + 1);
  }
  return { open: [...walked.keys()].filter(e => !walked.has(e.split(" ").reverse().join(" "))), most: Math.max(...walked.values()) };
}

/** Triangle t's corners' heights, its middle in plan, and its normal by the right hand round its corners (unnormalized, -0 read as 0). */
function face(m: TrunkMesh, t: number): { ys: number[]; mx: number; mz: number; n: number[] } {
  const p = (k: number, a: number): number => {
    const index = 3 * held(m.indices[t * 3 + k], t * 3 + k, m.indices.length) + a;
    return held(m.positions[index], index, m.positions.length);
  };
  const u = [0, 1, 2].map(a => p(1, a) - p(0, a)), v = [0, 1, 2].map(a => p(2, a) - p(0, a));
  const n = [held(u[1], 1, u.length) * held(v[2], 2, v.length) - held(u[2], 2, u.length) * held(v[1], 1, v.length), held(u[2], 2, u.length) * held(v[0], 0, v.length) - held(u[0], 0, u.length) * held(v[2], 2, v.length), held(u[0], 0, u.length) * held(v[1], 1, v.length) - held(u[1], 1, u.length) * held(v[0], 0, v.length)];
  return { ys: [0, 1, 2].map(k => p(k, 1)), mx: (p(0, 0) + p(1, 0) + p(2, 0)) / 3, mz: (p(0, 2) + p(1, 2) + p(2, 2)) / 3, n: n.map(q => q + 0) };
}

describe("welding", () => {
  test("numbers each position in the order it first appears, -0 the same as 0", () => {
    expect([...weld(Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, 0, -0, 0, 0, 1, 0, 0))]).toStrictEqual([0, 1, 0, 0, 1]);
  });
});

describe("closing the cut", () => {
  test("of a square cone: four copies a quarter under it, a skirt of eight sides facing out and a floor of two facing down, every edge walked once each way", () => {
    const open = cones({ loop: SQUARE, apex: OVER }), m = closeCut(open, 0.25);
    // the cone's 5 vertices first, as they were; then a copy of each of the square's corners at y -0.25
    expect(m.positions.subarray(0, 15)).toStrictEqual(open.positions);
    const copies = [0, 1, 2, 3].map(q => [...m.positions.subarray(15 + 3 * q, 18 + 3 * q)]);
    expect([...copies].sort((p, q) => held(p[0], 0, p.length) - held(q[0], 0, q.length) || held(p[2], 2, p.length) - held(q[2], 2, q.length))).toStrictEqual([[0, -0.25, 0], [0, -0.25, 1], [1, -0.25, 0], [1, -0.25, 1]]);
    // each copy keeps the normal and texture coordinates of the corner straight over it
    copies.forEach((c, q) => {
      const over = SQUARE.findIndex(s => s[0] === held(c[0], 0, c.length) && s[2] === held(c[2], 2, c.length));
      expect([...m.normals.subarray(3 * (5 + q), 3 * (6 + q))]).toStrictEqual([over, 0, 0]);
      expect([...m.uvs.subarray(2 * (5 + q), 2 * (6 + q))]).toStrictEqual([over, -over]);
    });
    // the 4 sides as they were, then a skirt of 2 n = 8 triangles and a floor of n - 2 = 2
    expect(m.indices.length / 3).toBe(14);
    expect(m.indices.subarray(0, 12)).toStrictEqual(open.indices);
    expect(openEdges(m)).toStrictEqual({ open: [], most: 1 });
    for (let t = 4; t < 12; t++) {
      // a skirt side is upright and faces away from the square's middle, (0.5, 0.5)
      const { mx, mz, n } = face(m, t);
      expect(held(n[1], 1, n.length)).toBe(0);
      expect(held(n[0], 0, n.length) * (mx - 0.5) + held(n[2], 2, n.length) * (mz - 0.5)).toBeGreaterThan(0);
    }
    // each floor triangle is half the unit square, so its normal is exactly a unit long, and down
    for (let t = 12; t < 14; t++) expect([face(m, t).ys, face(m, t).n]).toStrictEqual([[-0.25, -0.25, -0.25], [0, -1, 0]]);
  });

  test("of two cones, each loop its own skirt and floor, both under the lower cone's lowest corner", () => {
    const low = SQUARE.map(([x, , z]) => [x + 3, -0.5, z]);
    const m = closeCut(cones({ loop: SQUARE, apex: OVER }, { loop: low, apex: [3.5, 0.5, 0.5] }), 0.125);
    // 10 vertices and 8 copies; 8 sides, two skirts of 8 and two floors of 2
    expect(m.positions.length / 3).toBe(18);
    expect(m.indices.length / 3).toBe(8 + 16 + 4);
    for (let v = 10; v < 18; v++) expect(held(m.positions[3 * v + 1], 3 * v + 1, m.positions.length)).toBe(-0.625);
    expect(openEdges(m)).toStrictEqual({ open: [], most: 1 });
  });

  test("of a cone already closed adds nothing", () => {
    const shut = closeCut(closeCut(cones({ loop: SQUARE, apex: OVER }), 0.25), 0.5);
    expect([shut.positions.length / 3, shut.indices.length / 3, shut.normals.length / 3, shut.uvs.length / 2]).toStrictEqual([9, 14, 9, 9]);
  });

  test("refuses a cut whose loop runs clockwise seen from above: a cone wound inside out", () => {
    const inward = cones({ loop: [...SQUARE].reverse(), apex: OVER });
    expect(() => closeCut(inward, 0.25)).toThrow(/^TRUNK_CUT_UPWARD: the cut's loop of 4 corners from vertex \d runs clockwise seen from above \(plan area -1\)$/);
  });

  test("refuses a cut that is not round in plan: a lone upright triangle, whose loop has no area from above", () => {
    const wall: TrunkMesh = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0.5, 1, 0), normals: new Float32Array(9), uvs: new Float32Array(6), indices: Uint32Array.of(0, 1, 2) };
    expect(() => closeCut(wall, 0.25)).toThrow(/^TRUNK_CUT_UPWARD: the cut's loop of 3 corners from vertex \d runs clockwise seen from above \(plan area 0\)$/);
  });

  test("refuses two loops meeting at a corner, naming its position number", () => {
    // the second square's first corner is the first's third, (1, 0, 1): position 2, the third to appear
    const touching = SQUARE.map(([x, , z]) => [x + 1, 0, z + 1]);
    expect(() => closeCut(cones({ loop: SQUARE, apex: OVER }, { loop: touching, apex: [1.5, 1, 1.5] }), 0.25))
      .toThrow(/^TRUNK_CUT_BRANCHED: two edges of the cut end at position 2$/);
  });

  test("refuses a loop crossing itself in plan, whose floor cannot cover its plan area of 3 once", () => {
    // (0, 1) to (3, 0) crosses (3, 3) to (0, 0) at (0.75, 0.75): two lobes wound against each other,
    // whose signed areas sum, by the shoelace formula over (x, z), to (-3 + 9 + 0 + 0) / 2 = 3
    const eight = [[0, 0, 1], [3, 0, 0], [3, 0, 3], [0, 0, 0]];
    expect(() => closeCut(cones({ loop: eight, apex: [1.5, 1, 1.5] }), 0.25)).toThrow(/^TRUNK_CUT_UNTRIANGULATED: the floor under the cut's loop from vertex \d covers [-\d.e]+ of its plan area 3$/);
  });
});
