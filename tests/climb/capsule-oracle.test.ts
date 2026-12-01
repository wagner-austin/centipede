/**
 * capsule-oracle.ts against references outside it: a box's exact signed distance (the standard one,
 * |max(q, 0)| + min(max(qx, qy, qz), 0) for q = |p - centre| - half), an L-shaped prism's sign (inside
 * exactly when inside one of the two boxes it is the union of) and its distance outside (the nearer
 * of the two boxes'), each over generated points; and the limb and patch bounds on cases worked by hand.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { held } from "../../src/util.js";
import { seededRandom } from "../../src/world/random.js";
import { CapsuleOracle, Feature, closestFeature, winding } from "./capsule-oracle.js";
import { drawnSolids, type Solid } from "./mesh-solid.js";
import type { P3 } from "./tri-contact.js";

const p = (x: number, y: number, z: number): P3 => ({ x, y, z });

/** One closed solid from corners and faces counter-clockwise from outside, through mesh-solid.ts's checks. */
function solid(corners: readonly (readonly [number, number, number])[], faces: readonly (readonly number[])[]): Solid {
  const index: number[] = [];
  for (const f of faces) for (let c = 1; c + 1 < f.length; c++) index.push(held(f[0], 0, f.length), held(f[c], c, f.length), held(f[c + 1], c + 1, f.length));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corners.flat(), 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g);
  mesh.name = "tree:0,0:low";
  mesh.userData["component"] = "trunk";
  new THREE.Group().add(mesh);
  const solids = drawnSolids([mesh], 1);
  return held(solids[0], 0, solids.length);
}

/** The cube [-1, 1]^3. */
const CUBE = solid(
  [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]],
  [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]],
);

/** The box [x0, x1] x [y0, y1] x [z0, z1]'s exact signed distance. */
function boxSdf(q: P3, lo: readonly number[], hi: readonly number[]): number {
  const d = [q.x, q.y, q.z].map((v, a) => Math.abs(v - (held(lo[a], a, lo.length) + held(hi[a], a, hi.length)) / 2) - (held(hi[a], a, hi.length) - held(lo[a], a, lo.length)) / 2);
  return Math.hypot(...d.map(v => Math.max(v, 0))) + Math.min(Math.max(...d), 0);
}

/**
 * The L in plan, (0,0) (2,0) (2,1) (1,1) (1,2) (0,2) in (x, z), extruded over y 0 to 1: the boxes
 * [0,2] x [0,1] x [0,1] and [0,1] x [0,1] x [1,2]. Its floor is fanned from the inner corner, (1,1),
 * wound to face down, its roof the same wound up, and each wall faces out of the L.
 */
const PLAN = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] as const;
const ELL = solid(
  [...PLAN.map(([x, z]) => [x, 0, z] as const), ...PLAN.map(([x, z]) => [x, 1, z] as const)],
  [
    [3, 4, 5], [3, 5, 0], [3, 0, 1], [3, 1, 2],
    [9, 11, 10], [9, 6, 11], [9, 7, 6], [9, 8, 7],
    ...PLAN.map((_, i) => [i, i + 6, ((i + 1) % 6) + 6, (i + 1) % 6]),
  ],
);

/**
 * A knife: the triangle A (0,0), B (1,0), C (0.2, 0.05) in (x, y), its edge at B 3.6 degrees sharp,
 * extruded over z 0 to 1. Its face along AB is fanned from B's lower corner to eleven points down A's
 * edge, so that corner holds eleven of that face's triangles and one of the face along BC: a vertex
 * normal not weighted by angle leans towards AB's, and one face's normal alone is wrong for a point
 * off the edge towards the other face. The face along CA is fanned from C's lower corner to the same
 * points. Its sign is exact by the planes: inside when within the triangle and 0 < z < 1.
 */
const Z = Array.from({ length: 11 }, (_, k) => k / 10);
const KNIFE = solid(
  [...Z.map(z => [0, 0, z] as const), [1, 0, 0], [1, 0, 1], [0.2, 0.05, 0], [0.2, 0.05, 1]],
  [
    // along AB (y = 0, facing -y): from B's lower corner (11) to A's edge, then up to B's upper corner (12)
    ...Z.slice(0, 10).map((_, k) => [11, k + 1, k]), [11, 12, 10],
    // along BC, facing (0.05, 0.8)
    [11, 13, 14, 12],
    // along CA, facing (-0.05, 0.2): from C's lower corner (13) to A's edge, then to C's upper corner (14)
    ...Z.slice(0, 10).map((_, k) => [13, k, k + 1]), [13, 10, 14],
    // the ends
    [0, 13, 11], [10, 12, 14],
  ],
);
const inKnife = (q: P3): boolean => {
  const side = (ax: number, ay: number, bx: number, by: number): number => (bx - ax) * (q.y - ay) - (by - ay) * (q.x - ax);
  return side(0, 0, 1, 0) > 0 && side(1, 0, 0.2, 0.05) > 0 && side(0.2, 0.05, 0, 0) > 0 && q.z > 0 && q.z < 1;
};

describe("the knife, whose sharp edge and unevenly fanned corner only the pseudonormals sign rightly", () => {
  const oracle = new CapsuleOracle([KNIFE], 0.25);

  test("over 4000 generated points within 0.2 of its sharp edge and corner, the sign is the planes'", () => {
    const rng = seededRandom(7);
    let inside = 0, outside = 0;
    for (let k = 0; k < 4000; k++) {
      const z = k % 2 === 0 ? rng() * 0.2 - 0.1 : rng(), q = p(1 + rng() * 0.4 - 0.3, rng() * 0.4 - 0.2, z);
      const got = oracle.signed(q, 1), label = `(${String(q.x)}, ${String(q.y)}, ${String(q.z)})`;
      if (Math.abs(got) < 1e-9) continue;
      expect(got < 0, label).toBe(inKnife(q));
      if (got < 0) inside++; else outside++;
    }
    expect(inside).toBeGreaterThan(20);
    expect(outside).toBeGreaterThan(2000);
  });

  test("a point off the sharp edge 17.7 degrees below +x, behind BC's plane, is outside on the edge", () => {
    // from B the point lies along (0.001624, -0.00052): within the edge's outside wedge, which runs from
    // AB's normal (0, -1) round through +x to BC's (0.0624, 0.998), yet its dot with BC's normal is
    // 0.000101 - 0.000519 < 0, so BC's plane alone would put it inside
    const n = Math.hypot(0.05, 0.8), q = p(1 + 0.01 * (0.05 / n) + 0.001, 0.01 * (0.8 / n) - 0.0105, 0.5);
    const near = oracle.nearest(q, 1);
    if (near === null) throw new Error("no bark");
    expect(q.y).toBeLessThan(0);
    expect(near.feature).toBe(Feature.Edge);
    expect(near.distance).toBeGreaterThan(0);
  });
});

describe("the closest feature of the unit triangle (0,0,0) (1,0,0) (0,1,0)", () => {
  const a = p(0, 0, 0), b = p(1, 0, 0), c = p(0, 1, 0), out = { x: NaN, y: NaN, z: NaN, feature: Feature.Face, which: -1 };
  test.each([
    ["over its face", p(0.25, 0.25, 3), [0.25, 0.25, 0], Feature.Face, 0],
    ["past corner a", p(-1, -2, 1), [0, 0, 0], Feature.Vertex, 0],
    ["past corner b", p(3, -1, 0), [1, 0, 0], Feature.Vertex, 1],
    ["past corner c", p(-1, 4, 0), [0, 1, 0], Feature.Vertex, 2],
    ["beside edge ab", p(0.5, -1, 1), [0.5, 0, 0], Feature.Edge, 0],
    ["beside edge bc", p(1, 1, 0), [0.5, 0.5, 0], Feature.Edge, 1],
    ["beside edge ca", p(-1, 0.5, -2), [0, 0.5, 0], Feature.Edge, 2],
  ])("%s", (_, q, at3, feature, which) => {
    closestFeature(q, a, b, c, out);
    expect([out.x, out.y, out.z, out.feature, out.which]).toEqual([...at3, feature, which]);
  });
});

describe("the cube [-1, 1]^3", () => {
  const oracle = new CapsuleOracle([CUBE], 0.5);

  test("over 3000 generated points within 2 of it, the signed distance is the box's own", () => {
    const rng = seededRandom(1128);
    for (let k = 0; k < 3000; k++) {
      const q = p(rng() * 6 - 3, rng() * 6 - 3, rng() * 6 - 3), want = boxSdf(q, [-1, -1, -1], [1, 1, 1]);
      if (Math.abs(want) > 2) continue;
      expect(oracle.signed(q, 2), `(${String(q.x)}, ${String(q.y)}, ${String(q.z)})`).toBeCloseTo(want, 12);
    }
  });

  test("its centre, 1 deep, is found inside with a search reaching 0.5, widened until it meets the bark", () => {
    expect(oracle.nearest(p(0, 0, 0), 0.5)).toBeNull();
    expect(winding(CUBE, p(0, 0, 0))).toBeCloseTo(1, 12);
    expect(oracle.signed(p(0, 0, 0), 0.5)).toBe(-1);
  });

  test("a point 4 off it reads as clear by the reach, 0.5, and its winding number is 0", () => {
    expect(winding(CUBE, p(0, 5, 0))).toBeCloseTo(0, 12);
    expect(oracle.signed(p(0, 5, 0), 0.5)).toBe(0.5);
  });

  test("a point within the cube's bounds but past a corner's reach is outside: its winding number is 0", () => {
    expect(oracle.signed(p(2.5, 0, 0), 0.5)).toBe(0.5);
  });

  test("a limb 1 above its top, radius 0.25: proved 0.25 clear at a floor of 0 from its middle alone, 0.75 to within h / 2 when asked all", () => {
    expect(oracle.limb(p(-0.5, 2, 0), p(0.5, 2, 0), 0.25, 0.005, 0, 3)).toBe(0.25);
    const all = oracle.limb(p(-0.5, 2, 0), p(0.5, 2, 0), 0.25, 0.005, Infinity, 3);
    expect(all).toBeLessThanOrEqual(0.75);
    expect(all).toBeGreaterThanOrEqual(0.75 - 0.0025);
  });

  test("a limb of radius 0.1 thrust down to (0, 0.5, 0), half a unit in, is 0.6 in to within h / 2", () => {
    const deep = oracle.limb(p(0, 2, 0), p(0, 0.5, 0), 0.1, 0.005, Infinity, 3);
    expect(deep).toBeLessThanOrEqual(-0.6);
    expect(deep).toBeGreaterThanOrEqual(-0.6 - 0.0025);
  });

  test("a body patch 0.5 above its top is bounded at 0.5 - h / sqrt(3)", () => {
    expect(oracle.patch(p(-0.5, 1.5, -0.5), p(0.5, 1.5, -0.5), p(0, 1.5, 0.5), 0.1, 3)).toBeCloseTo(0.5 - 0.1 / Math.sqrt(3), 12);
  });
});

describe("the L-shaped prism, whose inner corner is a concave edge", () => {
  const oracle = new CapsuleOracle([ELL], 0.5);
  const a = { lo: [0, 0, 0], hi: [2, 1, 1] }, b = { lo: [0, 0, 1], hi: [1, 1, 2] };

  test("over 3000 generated points round it, the sign is the union's, and outside it the distance is the nearer box's", () => {
    const rng = seededRandom(389);
    let inside = 0;
    for (let k = 0; k < 3000; k++) {
      const q = p(rng() * 3 - 0.5, rng() * 2 - 0.5, rng() * 3 - 0.5), da = boxSdf(q, a.lo, a.hi), db = boxSdf(q, b.lo, b.hi), want = Math.min(da, db);
      if (Math.abs(want) < 1e-6) continue;
      const got = oracle.signed(q, 4), label = `(${String(q.x)}, ${String(q.y)}, ${String(q.z)})`;
      expect(Math.sign(got), label).toBe(Math.sign(want));
      if (want > 0) expect(got, label).toBeCloseTo(want, 12);
      else inside++;
    }
    expect(inside).toBeGreaterThan(300);
  });

  test("a point inside facing the concave edge, (0.9, 0.5, 0.9), is 0.1 sqrt 2 in, its nearest bark on the edge", () => {
    const near = oracle.nearest(p(0.9, 0.5, 0.9), 1);
    if (near === null) throw new Error("no bark");
    expect(near.feature).toBe(Feature.Edge);
    expect(near.distance).toBeCloseTo(-Math.hypot(0.1, 0.1), 12);
  });

  test("a point in the notch, (1.9, 0.5, 1.9), inside the L's bounds but 0.9 off it, reads as clear by the reach, 0.5", () => {
    expect(winding(ELL, p(1.9, 0.5, 1.9))).toBeCloseTo(0, 12);
    expect(oracle.signed(p(1.9, 0.5, 1.9), 0.5)).toBe(0.5);
  });

  test("a point outside beyond the concave edge, (1.2, 0.5, 1.2), is 0.2 off the wall at x 1, nearer than the edge", () => {
    const near = oracle.nearest(p(1.2, 0.5, 1.2), 1);
    if (near === null) throw new Error("no bark");
    expect(near.distance).toBeCloseTo(0.2, 12);
  });
});
