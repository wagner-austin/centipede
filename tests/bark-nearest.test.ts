/**
 * The nearest bark on a single triangle (src/bark-nearest.ts barkNearest, through its closest point)
 * against a reference worked another way: the point's projection on the triangle's plane where it
 * falls inside the triangle, else the nearest of its three edges' clamped projections. One triangle
 * at a time, so no neighbour sharing a corner or edge can stand in for a wrong answer, and every one
 * of the seven regions round a triangle (its face, three edges, three corners) is met.
 */
import { describe, expect, test } from "vitest";
import { barkNearest, barkSegmentClear, newBarkHit } from "../src/bark-nearest.js";
import { METRE, buildScan, standTree, type TreeShape } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { boxMesh, triangles } from "./tree-fixtures.js";

const sub = (a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: readonly [number, number, number], b: readonly [number, number, number]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: readonly [number, number, number], d: readonly [number, number, number], t: number): [number, number, number] => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];

/** The point of triangle (a, b, c) nearest p, and the region round the triangle it lies in. */
function reference(
  p: [number, number, number], a: [number, number, number], b: [number, number, number], c: [number, number, number],
): { q: [number, number, number]; region: "face" | "edge" | "corner" } {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  // the barycentric weights of p's projection, from the normal equations
  const d00 = dot(ab, ab), d01 = dot(ab, ac), d11 = dot(ac, ac), d20 = dot(ap, ab), d21 = dot(ap, ac), den = d00 * d11 - d01 * d01;
  const s = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
  if (s >= 0 && w >= 0 && s + w <= 1) return { q: along(along(a, ab, s), ac, w), region: "face" };
  let best: { q: [number, number, number]; region: "face" | "edge" | "corner"; d: number } = { q: a, region: "corner", d: Infinity };
  for (const [e0, e1] of [[a, b], [b, c], [c, a]] as const) {
    const e = sub(e1, e0), t = Math.min(1, Math.max(0, dot(sub(p, e0), e) / dot(e, e))), q = along(e0, e, t), d = Math.hypot(...sub(p, q));
    if (d < best.d) best = { q, region: t === 0 || t === 1 ? "corner" : "edge", d };
  }
  return { q: best.q, region: best.region };
}

describe("a hit with nothing found yet", () => {
  test("has no bark, so no point or way out, no face, triangle or tree, and no work done: gap Infinity, the rest of its answer NaN, its counts 0", () => {
    expect(newBarkHit()).toStrictEqual({ gap: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, tri: -1, fx: NaN, fy: NaN, fz: NaN, tree: null, cubes: 0, read: 0, measured: 0 });
  });
});

describe("the scan's bounds", () => {
  test("still let bark exactly the reach off a box's face be found, beyond each of its six faces", () => {
    // every value a sum of powers of two, so each sum and difference is exact; scale 0.0075 makes a unit
    // one scan metre (0.0075 x 400 / 3 is exactly 1) and turn 0 leaves x and z as they are
    const box = standTree(buildScan("box", boxMesh(-0.0625, 0.0625, -0.015625, 0.25, -0.0625, 0.0625)), 0.0075, 0);
    const r = 0.0078125, mid = 0.125;
    expect(box.k).toBe(1);
    const beyond: [number, number, number][] = [
      [-0.0625 - r, mid, 0], [0.0625 + r, mid, 0], [0, -0.015625 - r, 0], [0, 0.25 + r, 0], [0, mid, -0.0625 - r], [0, mid, 0.0625 + r],
    ];
    for (const [x, y, z] of beyond) expect(barkNearest(box, x, y, z, r, null, newBarkHit()).gap).toBe(r);
  });
});

describe("the nearest bark on one triangle", () => {
  test("is the reference's nearest point and distance, over every region round generated triangles", () => {
    const rng = seededRandom(53), seen = { face: 0, edge: 0, corner: 0 };
    // a triangle within 1.5 cm round a point 3 cm up, as a float32 mesh holds it
    const corner = (): [number, number, number] => [Math.fround((rng() - 0.5) * 0.015), Math.fround(0.03 + (rng() - 0.5) * 0.015), Math.fround((rng() - 0.5) * 0.015)];
    let tri: [[number, number, number], [number, number, number], [number, number, number]] = [corner(), corner(), corner()];
    let s = standTree(buildScan("one", triangles(tri)), 1, 0);
    for (let c = 0; c < 1200; c++) {
      // twelve points round each triangle: over its plane, past its edges and corners, off it on either side
      if (c % 12 === 0) { const a = corner(), b = corner(), t = corner(); tri = [a, b, t]; s = standTree(buildScan("one", triangles(tri)), 1, 0); }
      const [a, b, t] = tri;
      const p: [number, number, number] = [(rng() - 0.5) * 0.03, 0.03 + (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.03];
      const want = reference(p, a, b, t), d = Math.hypot(...sub(p, want.q));
      if (d > 0.019) continue;
      const hit = barkNearest(s, p[0] * METRE, p[1] * METRE, p[2] * METRE, Infinity, null, newBarkHit());
      expect(Math.abs(hit.gap)).toBeCloseTo(d * METRE, 6);
      expect(hit.x).toBeCloseTo(want.q[0] * METRE, 6);
      expect(hit.y).toBeCloseTo(want.q[1] * METRE, 6);
      expect(hit.z).toBeCloseTo(want.q[2] * METRE, 6);
      seen[want.region]++;
    }
    expect(seen.face).toBeGreaterThan(30);
    expect(seen.edge).toBeGreaterThan(30);
    expect(seen.corner).toBeGreaterThan(30);
  });
});

/** A mesh of the given triangles stood at scale 0.0075 and turn 0, so a unit is a scan metre exactly. */
const exact = (...tris: [number, number, number][][]): TreeShape => standTree(buildScan("exact", triangles(...tris)), 0.0075, 0);
/**
 * The gap, the bark point, the way out and the work of a search with no reach but the hash's. The way
 * out's zeros are read as +0: turning by sine 0 and cosine 1 signs them as the arithmetic falls.
 */
function search(s: TreeShape, p: readonly [number, number, number]): number[] {
  const hit = barkNearest(s, p[0], p[1], p[2], Infinity, null, newBarkHit());
  return [hit.gap, hit.x, hit.y, hit.z, hit.nx + 0, hit.ny + 0, hit.nz + 0, hit.read, hit.measured];
}

describe("the scan's bounds, passed", () => {
  test("by a hair beyond any one of a box's six faces past the reach, look up no cube", () => {
    const box = standTree(buildScan("box", boxMesh(-0.0625, 0.0625, -0.015625, 0.25, -0.0625, 0.0625)), 0.0075, 0);
    // every value a sum of powers of two, as above: 2^-10 past the reach of 2^-7
    const past = 0.0078125 + 0.0009765625, mid = 0.125;
    const beyond: [number, number, number][] = [
      [-0.0625 - past, mid, 0], [0.0625 + past, mid, 0], [0, -0.015625 - past, 0], [0, 0.25 + past, 0], [0, mid, -0.0625 - past], [0, mid, 0.0625 + past],
    ];
    for (const [x, y, z] of beyond) {
      const hit = barkNearest(box, x, y, z, 0.0078125, null, newBarkHit());
      expect([hit.gap, hit.cubes]).toStrictEqual([Infinity, 0]);
    }
  });
});

describe("of triangles exactly as near, sharing no point", () => {
  // the point p = (-b, -b, v) has two corners exactly b off: W = (-b, 0, v), of a triangle in the
  // plane y = 0 over the cube [-0.02, 0) x [0, 0.02) x [0, 0.02), and V = (0, -b, v), of one in the
  // plane x = 0 over [0, 0.02) x [-0.02, 0) x [0, 0.02). Both cubes are exactly b off p, and W's is
  // looked up first (the lookup runs x, then y, then z, upward). Every value is a sum of powers of two
  // and each nearest point a corner, so each distance is b to the bit, as is the gap with a unit a metre
  const b = 0.0078125, c = 0.00390625, v = 0.015625, p = [-b, -b, v] as const;
  const W = (tilt: number): [number, number, number][] => [[-b, 0, v], [-b - c, 0, v], [-b, tilt, v + c]];
  const V = (tilt: number): [number, number, number][] => [[0, -b, v], [0, -b - c, v], [tilt, -b, v + c]];

  test("facing the point as squarely, the first read is taken: W's, whose face (+y) has the point behind it", () => {
    // both faces turn straight to or from the point: W's normal (0, 1, 0), V's (-1, 0, 0). The point is
    // inside, so the way out is from it back through W, along +y
    expect(search(exact(W(0), V(0)), p)).toStrictEqual([-b, -b, 0, v, 0, 1, 0, 2, 2]);
  });

  test("the one the point faces more squarely is taken, read last: V's, whose face (-x) the point is before", () => {
    // W's face tipped to (0, 1, -1) / sqrt 2 faces the point at 45 degrees, V's straight on
    expect(search(exact(W(c), V(0)), p)).toStrictEqual([b, 0, -b, v, -1, 0, 0, 2, 2]);
  });

  test("the one the point faces more squarely is kept, read first, over one read after it", () => {
    // V's face tipped to (-1, 0, 1) / sqrt 2: W's, straight on, stays
    expect(search(exact(W(0), V(c)), p)).toStrictEqual([-b, -b, 0, v, 0, 1, 0, 2, 2]);
  });

  test("within HASH_TIE, a squarer front-face beats a grazing back-face closer by float64 rounding noise", () => {
    // Moving p's y up by 1e-14 puts W(c) (grazing back-face) 1e-14 closer than V(0) (straight-on
    // front-face), within HASH_TIE = 1e-12: V(0) still wins so the open-air point stays positive.
    const hit = barkNearest(exact(W(c), V(0)), -b, -b + 1e-14, v, 1, null, newBarkHit());
    expect(hit.gap).toBeGreaterThan(0);
    expect(hit.gap).toBeCloseTo(b, 12);
    expect([hit.fx, hit.fy, hit.fz]).toStrictEqual([-1, 0, 0]);
    expect(hit.nx).toBeCloseTo(-1, 11);
  });
});

describe("a triangle whose bounding sphere comes exactly as near as the nearest found", () => {
  test("is measured, and kept only if nearer or squarer", () => {
    // p = (e, e, e) with e = 2^-7, all in one hash cube. The first triangle's corner (e, e, e - f) is f
    // = 2^-9 off, its face (+z) straight on. The second's corners (e, e, e + f), (e + f, e, e + 4f) and
    // (e - f, e, e + 4f) average (e, e, e + 3f), and the farthest of them, the first, is 2f from that:
    // its sphere comes 3f - 2f = f near, exactly the nearest found. Its nearest point, its first
    // corner, is f off too, but the point lies in its plane, so it faces it not at all
    const e = 0.0078125, f = 0.001953125;
    const s = exact([[e, e, e - f], [e + f, e, e - f], [e, e + f, e - f]], [[e, e, e + f], [e + f, e, e + 4 * f], [e - f, e, e + 4 * f]]);
    expect(search(s, [e, e, e])).toStrictEqual([f, e, e, e - f, 0, 0, 1, 1, 2]);
  });
});

describe("the side of a lone triangle", () => {
  // W's triangle of the cases above, alone: its face is +y, in the plane y = 0
  const b = 0.0078125, c = 0.00390625, v = 0.015625, s = (): TreeShape => exact([[-b, 0, v], [-b - c, 0, v], [-b, 0, v + c]]);

  test("for a point in its plane, off it, is outside: the gap is the distance, positive", () => {
    // (-b, 0, v - b) is b short of the corner (-b, 0, v) along z, which it faces not at all
    expect(search(s(), [-b, 0, v - b])).toStrictEqual([b, -b, 0, v, 0, 0, -1, 1, 1]);
  });

  test("for a point on its corner, is no gap, and the way out is its face's", () => {
    expect(search(s(), [-b, 0, v])).toStrictEqual([0, -b, 0, v, 0, 1, 0, 1, 1]);
  });
});

describe("barkSegmentClear and closestPointOnTri regions", () => {
  const tri = (): TreeShape => exact([[0.002, 0.005, 0.002], [0.014, 0.005, 0.002], [0.002, 0.005, 0.014]]);

  test("covers all 7 triangle Voronoi regions in single-shell barkNearest and 1D sphere skips", () => {
    const s = tri();
    const probes: readonly (readonly [number, number, number])[] = [
      [0.001, 0.005, 0.001], // vertex A
      [0.016, 0.005, 0.001], // vertex B
      [0.008, 0.005, 0.001], // edge AB
      [0.001, 0.005, 0.016], // vertex C
      [0.001, 0.005, 0.008], // edge AC
      [0.010, 0.005, 0.010], // edge BC
      [0.005, 0.008, 0.005], // face interior
    ];
    for (const [x, y, z] of probes) {
      const hit = barkNearest(s, x, y, z, 0.006, null, newBarkHit());
      expect(Number.isFinite(hit.gap)).toBe(true);
    }
    // Single-shell query (maxShell === 0) with far triangles rejected along sx, sy, sz and plane.
    const two = exact(
      [[0.001, 0.001, 0.001], [0.003, 0.001, 0.001], [0.001, 0.003, 0.001]],
      [[0.016, 0.016, 0.016], [0.018, 0.016, 0.016], [0.016, 0.018, 0.016]],
    );
    const nearHit = barkNearest(two, 0.002, 0.002, 0.002, 0.003, null, newBarkHit());
    expect(nearHit.tri).toBe(0);
    expect(nearHit.gap).toBeLessThan(0.003);
  });

  test("barkSegmentClear exercises single-cube and multi-cube paths, AABB skips, plane-slab skips, and piercing hits", () => {
    const s = tri();
    // Single-cube parallel segment safely above and below the triangle plane (plane-slab skip both signs).
    expect(barkSegmentClear(s, 0.004, 0.012, 0.004, 0.008, 0.012, 0.004, 0.002)).toBe(true);
    expect(barkSegmentClear(s, 0.004, -0.002, 0.004, 0.008, -0.002, 0.004, 0.002)).toBe(true);
    // Single-cube segment piercing the triangle interior -> false via segCrossesTri.
    expect(barkSegmentClear(s, 0.005, 0.009, 0.005, 0.005, 0.001, 0.005, 0.001)).toBe(false);
    // Parallel segment in the triangle plane missing outside -> true (det === 0 in segCrossesTri).
    expect(barkSegmentClear(s, 0.017, 0.005, 0.017, 0.019, 0.005, 0.017, 0.001)).toBe(true);
    // Multi-cube segment spanning across cube boundary (0.02) and hitting vs clearing.
    expect(barkSegmentClear(s, -0.005, 0.009, 0.005, 0.025, 0.001, 0.005, 0.001)).toBe(false);
    expect(barkSegmentClear(s, -0.005, 0.015, 0.005, 0.025, 0.015, 0.005, 0.001)).toBe(true);
    // Segment whose endpoint misses triangle via u < 0, v < 0, and u + v > 1 in segCrossesTri.
    expect(barkSegmentClear(s, 0.0001, 0.009, 0.005, 0.0001, 0.001, 0.005, 0.0005)).toBe(true);
    expect(barkSegmentClear(s, 0.005, 0.009, 0.0001, 0.005, 0.001, 0.0001, 0.0005)).toBe(true);
    expect(barkSegmentClear(s, 0.012, 0.009, 0.012, 0.012, 0.001, 0.012, 0.0005)).toBe(true);
  });
});
