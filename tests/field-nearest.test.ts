/**
 * field-nearest.ts against answers worked by hand, on fields whose nearest points are known without
 * running the code (board task 389b1076; Codex's review, post 009ec76e and message 6310): boxLeast
 * against a search of its own square; a bowl, whose nearest point from its axis is its bottom up to
 * the height of its curve's centre and a whole ring of points past it, which is refused by name;
 * and a V, the higher of two planes, whose nearest point from over it is on the nearer of its faces,
 * the other a farther stationary point of its own, and from under its crease the crease itself, with
 * no face's normal through the point.
 */
import { describe, expect, test } from "vitest";
import { FieldNearest, NEAREST_CELLS, PROJECTION_STEPS, boxLeast, type FieldNearestHit } from "../src/field-nearest.js";
import type { HeightParts } from "../src/height-parts.js";
import type { FieldSlope } from "../src/grid.js";
import { seededRandom } from "../src/world/random.js";

const hit = (): FieldNearestHit => ({ x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, gap: NaN });

describe("boxLeast", () => {
  test("is the least over its square of the plan distance squared plus the plane's height over it squared, as a search of the square finds it, and where", () => {
    const next = seededRandom(81), cells = 400;
    for (let k = 0; k < 60; k++) {
      const h = 0.01 + next(), wx = (next() - 0.5) * 4 * h, wz = (next() - 0.5) * 4 * h, a = (next() - 0.5) * 2, gx = (next() - 0.5) * 3, gz = (next() - 0.5) * 3;
      const phi = (ux: number, uz: number): number => (ux - wx) ** 2 + (uz - wz) ** 2 + Math.max(0, a + gx * ux + gz * uz) ** 2;
      let searched = Infinity;
      for (let i = 0; i <= cells; i++) for (let j = 0; j <= cells; j++) searched = Math.min(searched, phi(-h + (2 * h * i) / cells, -h + (2 * h * j) / cells));
      // phi changes no faster than its slope's most over the square, 2 (|w| + h sqrt 2) for the plan
      // term and 2 (|a| + |g| h sqrt 2) |g| for the plane's: the least lies within that times half a
      // cell's diagonal under the least searched
      const g = Math.hypot(gx, gz), rate = 2 * (Math.hypot(wx, wz) + h * Math.SQRT2) + 2 * (Math.abs(a) + g * h * Math.SQRT2) * g;
      const u = { x: NaN, z: NaN }, least = boxLeast(wx, wz, h, a, gx, gz, u);
      expect(least).toBeLessThanOrEqual(searched + 1e-12);
      expect(least).toBeGreaterThanOrEqual(searched - rate * ((2 * h) / cells) * Math.SQRT1_2 - 1e-12);
      // and it is the value at the point it gives, which lies in the square
      expect(Math.max(Math.abs(u.x), Math.abs(u.z))).toBeLessThanOrEqual(h);
      expect(phi(u.x, u.z)).toBeCloseTo(least, 14);
    }
  });
});

/** A bowl y = (x^2 + z^2) / (2 rho): its second derivative rho^-1 along every line, so it curves up at 1 / rho and never down. */
const bowl = (rho: number): HeightParts<never> => ({
  within: (_x, _z, _r, out): never[] => { out.length = 0; return out; },
  partAt: (_p, x, z, out): FieldSlope => { out.y = (x * x + z * z) / (2 * rho); out.sx = x / rho; out.sz = z / rho; return out; },
  riseWithin: () => 1 / rho,
  fallWithin: () => 0,
});

describe("over a bowl", () => {
  const rho = 0.5, search = new FieldNearest(bowl(rho), PROJECTION_STEPS);

  test("from its axis under the centre of its curve, the nearest point is its bottom, the normal up through the point", () => {
    for (const y of [0.05, 0.2, 0.45]) {
      const h = search.find(0, y, 0, hit());
      expect([h.x, h.y, h.z, h.gap, h.nx, h.ny, h.nz]).toStrictEqual([0, 0, 0, y, -0, 1, -0]);
    }
  });

  test("from off its axis, the nearest point is where the bowl's normal passes through the point, found along the section through it", () => {
    // in the section through the axis and the point (x0, y0), the bowl point (r, r^2 / 2 rho) has its
    // normal through the point where (r - x0) + (r^2 / 2 rho - y0) r / rho = 0. Under rho the left side
    // rises with r, (1 - y0 / rho) r + r^3 / 2 rho^2 - x0, so it has one root, -x0 at 0 and over 0 at
    // 2, found by bisection; the points stand over the bowl and under 0.9 rho
    const next = seededRandom(82);
    for (let k = 0; k < 40; k++) {
      const x0 = 0.05 + next() * 0.45, low = (x0 * x0) / (2 * rho) + 0.02, y0 = low + next() * (0.9 * rho - low), a = next() * 2 * Math.PI;
      const g = (r: number): number => r - x0 + ((r * r) / (2 * rho) - y0) * (r / rho);
      expect(g(2)).toBeGreaterThan(0);
      let lo = 0, hi = 2;
      for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (g(m) < 0) lo = m; else hi = m; }
      const r = (lo + hi) / 2, d = Math.hypot(x0 - r, y0 - (r * r) / (2 * rho));
      const h = search.find(x0 * Math.cos(a), y0, x0 * Math.sin(a), hit());
      expect(h.gap).toBeCloseTo(d, 9);
      expect(Math.hypot(h.x - r * Math.cos(a), h.z - r * Math.sin(a))).toBeLessThan(1e-7);
    }
  });

  test("its steps cut short, goes on splitting to the same nearest point", () => {
    // two steps settle none of these: each search that would step to the foot of the perpendicular
    // splits instead, down to the squares the distances tell apart no further
    const short = new FieldNearest(bowl(rho), 2), next = seededRandom(85);
    for (let k = 0; k < 40; k++) {
      const x = (next() - 0.5) * 0.8, z = (next() - 0.5) * 0.8, y = (x * x + z * z) / (2 * rho) + 0.02 + next() * 0.3;
      const full = search.find(x, y, z, hit()), cut = short.find(x, y, z, hit());
      expect(cut.gap).toBeCloseTo(full.gap, 9);
      expect(Math.hypot(cut.x - full.x, cut.y - full.y, cut.z - full.z)).toBeLessThan(1e-6);
    }
  });

  test("from a point on it, the answer is the point, the normal the bowl's own", () => {
    const h = search.find(0.3, 0.09, 0, hit()), len = Math.hypot(0.6, 1);
    expect([h.x, h.y, h.z, h.gap]).toStrictEqual([0.3, 0.09, 0, 0]);
    expect([h.nx, h.ny, h.nz].map(v => Number(v.toFixed(12)))).toStrictEqual([-0.6 / len, 1 / len, -0].map(v => Number(v.toFixed(12))));
  });

  test("from its axis past the centre of its curve, a whole ring of points stands as near, and the search is refused by name", () => {
    // the bowl point at r has the distance squared r^2 + (y - r^2 / 2 rho)^2 from (0, y, 0), which is
    // stationary at r = 0 and on the ring r^2 = 2 rho (y - rho): from y 1 every point of the ring of
    // radius sqrt(0.5) stands sqrt(2 rho y - rho^2) = sqrt(0.75) off, nearer than the bottom
    expect(() => search.find(0, 1, 0, hit())).toThrow(new RegExp(`^SURFACE_NEAREST_UNRESOLVED: from \\(0, 1, 0\\) ([0-9]+) squares`));
    let kept = 0;
    try { search.find(0, 1, 0, hit()); } catch (e) { kept = Number(String(e).match(/\) ([0-9]+) squares/)?.[1]); }
    expect(kept).toBeGreaterThan(NEAREST_CELLS);
  });
});

/** A hill y = -(x^2 + z^2) / (2 rho): its second derivative -1 / rho along every line, so it curves down at 1 / rho and never up. */
const hill = (rho: number): HeightParts<never> => ({
  within: (_x, _z, _r, out): never[] => { out.length = 0; return out; },
  partAt: (_p, x, z, out): FieldSlope => { out.y = -(x * x + z * z) / (2 * rho); out.sx = -x / rho; out.sz = -z / rho; return out; },
  riseWithin: () => 0,
  fallWithin: () => 1 / rho,
});

describe("high over a tight hill", () => {
  const rho = 0.1, search = new FieldNearest(hill(rho), PROJECTION_STEPS);

  test("from many times its curve's radius above it, the nearest point is where the hill's normal passes through the point, found along the section through it", () => {
    // in the section through the axis and the point (x0, y0), the hill point (r, -r^2 / 2 rho) has its
    // normal through the point where (r - x0) + (-r^2 / 2 rho - y0)(-r / rho) = 0, that is
    // (1 + y0 / rho) r + r^3 / 2 rho^2 - x0 = 0: over the hill y0 > -rho, so the left side rises with r,
    // -x0 at 0 and over 0 at x0, one root, found by bisection. From 10 to 30 radii up the steps to the
    // foot of the perpendicular on each tangent plane overshoot along the hill's falling flank: some
    // step farther than the last (its share mu at least 1) and some leave the square they settle in
    const next = seededRandom(86);
    for (let k = 0; k < 60; k++) {
      const x0 = 0.5 + next() * 2, y0 = 1 + next() * 2, a = next() * 2 * Math.PI;
      const g = (r: number): number => (1 + y0 / rho) * r + (r * r * r) / (2 * rho * rho) - x0;
      expect([g(0) < 0, g(x0) > 0]).toStrictEqual([true, true]);
      let lo = 0, hi = x0;
      for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (g(m) < 0) lo = m; else hi = m; }
      const r = (lo + hi) / 2, d = Math.hypot(x0 - r, y0 + (r * r) / (2 * rho));
      const h = search.find(x0 * Math.cos(a), y0, x0 * Math.sin(a), hit());
      expect(h.gap).toBeCloseTo(d, 9);
      expect(Math.hypot(h.x - r * Math.cos(a), h.z - r * Math.sin(a))).toBeLessThan(1e-7);
    }
  });
});

/**
 * Crests y = A cos(k x), along z: within a quarter wave of a crest the field curves down, and beyond
 * up, at A k^2 at most either way. The bound on the rise is the square's own: none for a square whose
 * reach stays within a quarter wave of its crest, so the search is shown a square round one crest as
 * holding the only stationary point, though the next crest stands a wave off.
 */
const crests = (k: number, a: number): HeightParts<never> => ({
  within: (_x, _z, _r, out): never[] => { out.length = 0; return out; },
  partAt: (_p, x, _z, out): FieldSlope => { out.y = a * Math.cos(k * x); out.sx = -a * k * Math.sin(k * x); out.sz = 0; return out; },
  riseWithin: (_p, cx, _cz, r): number => {
    const wave = (2 * Math.PI) / k, crest = Math.round(cx / wave) * wave;
    return Math.abs(cx - crest) + r < wave / 4 ? 0 : a * k * k;
  },
  fallWithin: () => a * k * k,
});

describe("over crests a wave apart", () => {
  const k = 4, a = 0.5, search = new FieldNearest(crests(k, a), PROJECTION_STEPS);

  test("the nearest point is the one a search along the section finds, never a crest farther off the steps run on to", () => {
    // from (x0, y0) the field point at x lies hypot(x - x0, a cos(k x) - y0) off. It is searched every
    // 1e-4 within the point's height over the field of x0, which holds every nearer point, and refined
    // by bisection on the slope of the distance squared round the best, within a step of it. The steps
    // toward the foot of the perpendicular from 0.3 to 2.5 over the crests overshoot: run on past the
    // square they settle in, some reach the next crest's foot, farther off
    const next = seededRandom(87), cell = 1e-4;
    for (let n = 0; n < 60; n++) {
      const x0 = (next() - 0.5) * 4, y0 = a + 0.3 + next() * 2.2, z0 = (next() - 0.5) * 4;
      const dist = (x: number): number => Math.hypot(x - x0, a * Math.cos(k * x) - y0);
      const slope = (x: number): number => x - x0 - (a * Math.cos(k * x) - y0) * a * k * Math.sin(k * x);
      const span = y0 - a * Math.cos(k * x0);
      let bx = x0;
      for (let x = x0 - span; x <= x0 + span; x += cell) if (dist(x) < dist(bx)) bx = x;
      let lo = bx - cell, hi = bx + cell;
      expect([slope(lo) < 0, slope(hi) > 0]).toStrictEqual([true, true]);
      for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (slope(m) < 0) lo = m; else hi = m; }
      const x = (lo + hi) / 2, h = search.find(x0, y0, z0, hit());
      expect(h.gap).toBeCloseTo(dist(x), 9);
      expect([Math.abs(h.x - x) < 1e-6, Math.abs(h.z - z0) < 1e-6]).toStrictEqual([true, true]);
    }
  });
});

/** A V: the higher of the planes y = s x and y = -s x, over a base far under them, curving neither way. */
const vee = (s: number): HeightParts<number> => ({
  within: (_x, _z, _r, out): number[] => { out.length = 0; out.push(0, 1); return out; },
  partAt: (p, x, _z, out): FieldSlope => {
    const k = p === null ? 0 : p === 0 ? s : -s;
    out.y = p === null ? -100 : k * x; out.sx = k; out.sz = 0;
    return out;
  },
  riseWithin: () => 0,
  fallWithin: () => 0,
});

describe("over and under a V", () => {
  const s = 0.8, root = Math.hypot(1, s), search = new FieldNearest(vee(s), PROJECTION_STEPS);

  test("from over it, the nearest point is on the nearer face, the farther face's own nearest point passed over", () => {
    // from (x0, y0) the plane y = s x lies (y0 - s x0) / sqrt(1 + s^2) off, its foot at x0 + s (y0 -
    // s x0) / (1 + s^2), on its face (x > 0); the other face's foot, as far as (y0 + s x0) / root, on
    // its own (x < 0): both are stationary points of the distance, and the first is the nearer
    const next = seededRandom(83);
    for (let k = 0; k < 40; k++) {
      const y0 = 0.3 + next(), x0 = (0.02 + next() * 0.2) * y0, z0 = (next() - 0.5) * 4;
      const near = (y0 - s * x0) / root, far = (y0 + s * x0) / root, foot = x0 + (s * (y0 - s * x0)) / (1 + s * s);
      expect(foot).toBeGreaterThan(0);
      expect(x0 - (s * (y0 + s * x0)) / (1 + s * s)).toBeLessThan(0);
      expect(far).toBeGreaterThan(near);
      const h = search.find(x0, y0, z0, hit());
      expect(h.gap).toBeCloseTo(near, 9);
      expect([h.x - foot, h.z - z0].map(v => Math.abs(v) < 1e-6)).toStrictEqual([true, true]);
    }
  });

  test("from under its crease, the nearest point is the crease, the way to it the normal, through no face's", () => {
    // under the V, (x0, y0) with |x0| <= s |y0|: each face's foot lies past the crease, under the other
    // face, so the nearest point of either face's ray is its end, the crease at x 0
    const next = seededRandom(84);
    for (let k = 0; k < 40; k++) {
      const y0 = -(0.05 + next() * 0.5), x0 = (next() * 2 - 1) * s * -y0 * 0.9, z0 = (next() - 0.5) * 4;
      const d = Math.hypot(x0, y0), h = search.find(x0, y0, z0, hit());
      expect(h.gap).toBeCloseTo(-d, 9);
      expect(Math.abs(h.x)).toBeLessThan(1e-8);
      expect(Math.abs(h.z - z0)).toBeLessThan(1e-8);
      // the way from the point to the crease, out of the solid
      expect(h.nx).toBeCloseTo(-x0 / d, 6);
      expect(h.ny).toBeCloseTo(-y0 / d, 6);
    }
  });

  test("parallel parts with identical slopes (den === 0 in blendLeast) still resolve the higher plane", () => {
    const parallel: HeightParts<number> = {
      within: (_x, _z, _r, out): number[] => { out.length = 0; out.push(0); return out; },
      partAt: (p, _x, _z, out): FieldSlope => { out.y = p === null ? 0 : 1; out.sx = 0; out.sz = 0; return out; },
      riseWithin: () => 0,
      fallWithin: () => 0,
    };
    const h = new FieldNearest(parallel, PROJECTION_STEPS).find(0, -2, 0, hit());
    expect([h.x, h.y, h.z, h.nx + 0, h.ny, h.nz + 0, h.gap]).toStrictEqual([0, 1, 0, 0, 1, 0, -3]);
  });
});
