/**
 * Where a triangle of bark meets the body field (src/bark-seam.ts seamNearest), and the world's field
 * read from a tree's foot (FieldAtFoot). Each field is a few plain parts with their own slopes and
 * curve bounds worked by hand; the seam's nearest point is worked by hand where the field and the
 * triangle are planes, a crease or a bowl, and by a dense walk along the seam where the field waves.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { FieldAtFoot, SEAM_GAP, SEAM_TOLERANCE, seamNearest } from "../src/bark-seam.js";
import type { FieldSlope } from "../src/grid.js";
import { PartReader, type HeightParts } from "../src/height-parts.js";

/** A plain part: its height h(x, z), slope (sx, sz), and the most it curves up (rise) and down (fall). */
interface Part { h(x: number, z: number): number; sx(x: number, z: number): number; sz(x: number, z: number): number; rise: number; fall: number }

/** A field of a base and parts standing over it everywhere, counting the part readings it gives. */
class Parts implements HeightParts<Part> {
  reads = 0;
  constructor(private readonly base: Part, private readonly over: readonly Part[]) {}
  within(_x: number, _z: number, _r: number, out: Part[]): Part[] { out.length = 0; out.push(...this.over); return out; }
  partAt(p: Part | null, x: number, z: number, out: FieldSlope): FieldSlope {
    const q = p ?? this.base;
    this.reads++;
    out.y = q.h(x, z); out.sx = q.sx(x, z); out.sz = q.sz(x, z);
    return out;
  }
  riseWithin(p: Part | null): number { return (p ?? this.base).rise; }
  fallWithin(p: Part | null): number { return (p ?? this.base).fall; }
}

const plane = (y: number, sx: number, sz: number): Part => ({ h: (x, z) => y + sx * x + sz * z, sx: () => sx, sz: () => sz, rise: 0, fall: 0 });
const reader = (base: Part, ...over: Part[]): PartReader<Part> => new PartReader(new Parts(base, over));
const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const unset = (): THREE.Vector3 => v(NaN, NaN, NaN);
/**
 * How far off a field rising at most `slope` an answer may stand: a point halved to within
 * SEAM_TOLERANCE of the field along a line, or a piece's that wide, across which the height over the
 * field changes by at most (1 + slope) for each unit, from a bound at one corner to another.
 */
const off = (slope: number): number => 2 * (1 + slope) * SEAM_TOLERANCE;

// a triangle upright in the plane z = 0: its hypotenuse x + y = 1 runs from (2, -1) to (0, 1)
const A = v(0, -1, 0), B = v(2, -1, 0), C = v(0, 1, 0);

describe("the seam of an upright triangle", () => {
  test("over level soil is the line y = 0 across it, from x 0 to the hypotenuse at x 1", () => {
    // (0.5, -0.5, 0.3) stands 0.3 off the plane, 0.5 under the soil: its foot on the seam is (0.5, 0, 0)
    const out = unset(), d = seamNearest(A, B, C, 0.5, -0.5, 0.3, reader(plane(0, 0, 0)), Infinity, out);
    expect(d).toBeCloseTo(Math.sqrt(0.34), 12);
    // the slide's last step back onto the soil leaves its own rounding, some 3e-17
    expect([out.x, out.y, out.z].map((n) => Number(n.toFixed(12)))).toStrictEqual([0.5, 0, 0]);
  });

  test("beyond the hypotenuse, ends where the seam leaves the triangle, at (1, 0, 0)", () => {
    // the seam's line runs on to x 3, square under the point, but the triangle stops it at x 1
    const out = unset(), d = seamNearest(A, B, C, 3, 0.2, 0, reader(plane(0, 0, 0)), Infinity, out);
    const want = Math.hypot(2, 0.2);
    expect(d).toBeGreaterThanOrEqual(want - off(0));
    expect(d).toBeLessThanOrEqual(want + SEAM_GAP);
    expect(out.x).toBeLessThanOrEqual(1 + 1e-9);
    expect(Math.abs(out.y)).toBeLessThanOrEqual(off(0));
    expect(out.z).toBe(0);
  });

  test("over soil rising at a half, y = x / 2, is that line, from the origin to (2/3, 1/3)", () => {
    // the foot of (0.4, 0.6) on the line along (2, 1) is 1.4 / 5 of (2, 1), 0.8 / sqrt(5) off it in
    // the plane and 0.5 off the plane
    const out = unset(), d = seamNearest(A, B, C, 0.4, 0.6, 0.5, reader(plane(0, 0.5, 0)), Infinity, out);
    expect(d).toBeCloseTo(Math.sqrt(0.64 / 5 + 0.25), 12);
    expect([out.x, out.y, out.z].map((n) => Number(n.toFixed(12)))).toStrictEqual([0.56, 0.28, 0]);
  });

  test("met at a corner the soil passes through is that corner", () => {
    // only the corner (0, 0, 0) touches the soil: the rest of the triangle stands over it
    const out = unset(), d = seamNearest(v(0, 0, 0), v(1, 1, 0), v(-1, 1, 0), 0, 0.5, 1, reader(plane(0, 0, 0)), Infinity, out);
    expect(d).toBe(Math.hypot(0.5, 1));
    expect([out.x, out.y, out.z]).toStrictEqual([0, 0, 0]);
  });

  test("down a crease, y = 1.5 |x| as the higher of two planes, is the crease itself under a point straight under it", () => {
    // the seam is the crease's V in the plane; from (0, -1, 0.5) every point of the V but its foot is
    // farther, x^2 + (1 + 1.5 |x|)^2 rising from x 0 either way
    const out = unset(), d = seamNearest(v(-1, 2, 0), v(1, 2, 0), v(0, -1, 0), 0, -1, 0.5, reader(plane(0, -1.5, 0), plane(0, 1.5, 0)), Infinity, out);
    // the slide cannot settle across the crease, so the halving's point answers
    expect(d).toBeGreaterThanOrEqual(Math.hypot(1, 0.5) - off(1.5));
    expect(d).toBeLessThanOrEqual(Math.hypot(1, 0.5) + SEAM_GAP);
    expect(Math.abs(out.y - 1.5 * Math.abs(out.x))).toBeLessThanOrEqual(off(1.5));
    expect(out.z).toBe(0);
  });
});

describe("no seam answers", () => {
  test("a triangle wholly under the soil, or wholly over it, leaving out unwritten", () => {
    for (const y of [10, -10]) {
      const out = unset();
      expect(seamNearest(A, B, C, 0.5, 0, 0.3, reader(plane(y, 0, 0)), 7, out)).toBe(7);
      expect([out.x, out.y, out.z]).toStrictEqual([NaN, NaN, NaN]);
    }
  });

  test("a seam no nearer than within, which is answered instead", () => {
    // the seam's nearest point is sqrt(0.34), some 0.583, away: within 0.5 holds nothing nearer
    const out = unset();
    expect(seamNearest(A, B, C, 0.5, -0.5, 0.3, reader(plane(0, 0, 0)), 0.5, out)).toBe(0.5);
    expect([out.x, out.y, out.z]).toStrictEqual([NaN, NaN, NaN]);
    expect(seamNearest(A, B, C, 0.5, -0.5, 0.3, reader(plane(0, 0, 0)), 0.6, out)).toBeCloseTo(Math.sqrt(0.34), 12);
  });
});

describe("a level triangle the soil's bowl grazes", () => {
  // the soil y = top - 0.2 r^2, r from (0.3, 0.1) in plan, curves down 0.4 along every line, and
  // rises at 0.4 r, 0.92 at most over the triangle (its far corner 2.3 off); it crosses the level
  // triangle y = 0 round the circle of radius sqrt(top / 0.2), the triangle under it within, over it
  // without. Its middle is off the triangle's centroid, the origin, which the search reads first
  const bowl = (top: number): Part => ({
    h: (x, z) => top - 0.2 * ((x - 0.3) ** 2 + (z - 0.1) ** 2), sx: (x) => -0.4 * (x - 0.3), sz: (_x, z) => -0.4 * (z - 0.1), rise: 0, fall: 0.4,
  });
  const flat = [v(-1, 0, -1), v(2, 0, -1), v(-1, 0, 2)] as const;
  // the pieces a bound kept: about as many round the circle at each halving as its width in pieces,
  // and some twenty halvings to SEAM_TOLERANCE; each piece reads the field at its corners and
  // centre, and a halving twenty times more. A bound a hair's height off the field everywhere it
  // grazes keeps a band some sqrt(width) wide, a billion pieces at that width
  const WORK = 200_000;

  // at 1e-16 the circle, 2.2e-8 across, falls between the points the search reads: a piece 1e-6 wide
  // answers it
  test.each([[1e-16], [1e-14], [1e-9], [1e-6]])("at %f over it, is the circle's point toward the point, found in a bounded number of readings", (top) => {
    const parts = new Parts(bowl(top), []), out = unset(), [a, b, c] = flat;
    const d = seamNearest(a, b, c, 2, 1, 0, new PartReader(parts), Infinity, out);
    // the circle's point toward (2, 1, 0) lies r along the plan way from its middle to (2, 0)
    const r = Math.sqrt(top / 0.2), want = Math.hypot(Math.hypot(1.7, 0.1) - r, 1);
    expect(parts.reads).toBeLessThanOrEqual(WORK);
    // a piece 1e-6 wide centred rc from the bowl's middle is kept only where 0.2 rc^2 - top, its
    // centre's height over the soil, is within the 0.4 rc 1e-6 its corners' planes spread and the
    // 0.2e-12 of the soil's fall: within 2.1e-6 of the middle at 1e-14, so its point lies within 3.1e-6
    // of the circle, nearer the point by less than that, under off(1.2)'s 4.4e-6
    expect(d).toBeGreaterThanOrEqual(want - off(1.2));
    expect(d).toBeLessThanOrEqual(want + SEAM_GAP);
    expect(Math.abs(out.y - (top - 0.2 * ((out.x - 0.3) ** 2 + (out.z - 0.1) ** 2)))).toBeLessThanOrEqual(off(1.2));
  });

  test("a hair under it, never meets it, in a bounded number of readings", () => {
    // at top -1e-9 the soil stands 1e-9 under the triangle at its highest: no seam at all
    const parts = new Parts(bowl(-1e-9), []), out = unset(), [a, b, c] = flat;
    expect(seamNearest(a, b, c, 2, 1, 0, new PartReader(parts), Infinity, out)).toBe(Infinity);
    expect(parts.reads).toBeLessThanOrEqual(WORK);
    expect([out.x, out.y, out.z]).toStrictEqual([NaN, NaN, NaN]);
  });

  test("prunes immediately when opposing field planes pass individually yet leave no exposed overlap", () => {
    // Each plane (y = 2x and y = -2x) lies below one base corner of the triangle, so individual
    // part checks pass while the combined V-ridge max(2x, -2x) >= 0 sits strictly above every point.
    const out = unset(), parts = new Parts(plane(0.1, 2, 0), [plane(0.1, -2, 0)]);
    expect(seamNearest(v(-1, 0, 0), v(1, 0, 0), v(0, -1, 0), 0, 0, 0.5, new PartReader(parts), Infinity, out)).toBe(Infinity);
    expect([out.x, out.y, out.z]).toStrictEqual([NaN, NaN, NaN]);
  });
});

describe("over a field curving both ways", () => {
  // y = 0.3 sin 2x + 0.2 cos 3z curves along a unit (ux, uz) at -1.2 sin 2x ux^2 - 1.8 cos 3z uz^2:
  // never faster than 1.8 either way
  const wave: Part = { h: (x, z) => 0.3 * Math.sin(2 * x) + 0.2 * Math.cos(3 * z), sx: (x) => 0.6 * Math.cos(2 * x), sz: (_x, z) => -0.6 * Math.sin(3 * z), rise: 1.8, fall: 1.8 };
  // an upright triangle in the plane x = z: its points are (u c, y, u c), c = 1 / sqrt 2
  const c = Math.SQRT1_2, tri = [v(-3 * c, -1, -3 * c), v(3 * c, -1, 3 * c), v(0, 5, 0)] as const;
  const seamY = (u: number): number => 0.3 * Math.sin(2 * u * c) + 0.2 * Math.cos(3 * u * c);

  test.each([[0.3, 0.8, 0.2], [-1.2, -0.4, 0.9], [1.7, 0.1, -0.6], [0, 1.5, 0]])("from (%f, %f, %f), is the nearest of a walk along the seam every 1e-6", (px, py, pz) => {
    const far = (u: number): number => Math.hypot(u * c - px, seamY(u) - py, u * c - pz);
    // the seam stays within |y| 0.5, where the triangle spans u from -2.25 to 2.25 at least
    let best = 0;
    for (let k = -2_250_000; k <= 2_250_000; k++) if (far(k * 1e-6) < far(best)) best = k * 1e-6;
    const [a, b, t] = tri, out = unset(), d = seamNearest(a, b, t, px, py, pz, reader(wave), Infinity, out);
    expect(Math.abs(d - far(best))).toBeLessThanOrEqual(1e-9);
    // the walk finds its nearest to its own step
    expect(Math.abs(out.x / c - best)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(out.x - out.z)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(out.y - seamY(out.x / c))).toBeLessThanOrEqual(1e-12);
  });
});

describe("the world's field from a tree's foot", () => {
  test("reads every part at the foot's offset, its height from the foot's, its slope and curves unchanged", () => {
    // the world: a base y = 0.1 x + 0.2 z and a part 1 over it, curving up 3 and down 4 near (11, 22)
    const lift: Part = { h: (x, z) => 1 + 0.1 * x + 0.2 * z, sx: () => 0.1, sz: () => 0.2, rise: 3, fall: 4 };
    const world = new Parts(plane(0, 0.1, 0.2), [lift]), moved = new FieldAtFoot(world), f = moved.foot(10, 3, 20);
    expect(f).toBe(moved.reader);
    const top = f.read(1, 2, 0.5);
    // the world at (11, 22) is 1.1 + 4.4 = 5.5, the part 6.5, less the foot's 3
    expect([f.count, top.part, Number(top.y.toFixed(12)), top.sx, top.sz, top.rise, top.fall]).toStrictEqual([2, lift, 3.5, 0.1, 0.2, 3, 4]);
    expect(Number(f.reading(0).y.toFixed(12))).toBe(2.5);
  });
});
