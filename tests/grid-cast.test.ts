/**
 * A ray's first entry into the solid under a height grid (src/grid-cast.ts), against entries worked
 * by hand: down onto a bilinear cell and onto a flat one with an empty corner, in through the grid's
 * own side and through the upright side where a ramp meets a flat cell, across a saddle where the
 * blend is a quadratic along the ray, and the rays that enter nothing.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { NONE, sample } from "../src/grid.js";
import { castGrid, newGridHit, type Grid } from "../src/grid-cast.js";
import { seededRandom } from "../src/world/random.js";
import { near, ray } from "./cast-fixtures.js";

/** A 2 x 2 grid of unit cells from the origin: centres at 0.5 and 1.5, so one cell between them. */
const square = (a: number, b: number, c: number, d: number): Grid => ({ heights: Float64Array.of(a, b, c, d), ox: 0, oz: 0, n: 2, res: 1 });

describe("straight down", () => {
  test("onto a cell of four filled corners, its bilinear blend, the way out up its slope", () => {
    // corners 1, 2 / 3, 4: at the cell's middle the blend is 2.5, rising 1 along x and 2 along z
    const hit = castGrid(square(1, 2, 3, 4), ray(1, 10, 1, 0, -1, 0), 100, newGridHit());
    expect(near([hit.t, hit.nx, hit.ny, hit.nz], [7.5, -1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)], 1e-12)).toBe(true);
  });

  test("onto a cell with an empty corner, its highest filled corner, flat, as sample reads it", () => {
    const g = square(1, NONE, 3, 4), hit = castGrid(g, ray(1.2, 10, 0.7, 0, -1, 0), 100, newGridHit());
    expect(sample(g.heights, 0, 0, 2, 1, 1.2, 0.7)).toBe(4);
    expect([hit.t, hit.nx, hit.ny, hit.nz]).toStrictEqual([6, -0, 1, -0]);
  });

  test("a ray from on the surface enters it where it starts", () => {
    expect(castGrid(square(1, 2, 3, 4), ray(1, 2.5, 1, 0, -1, 0), 100, newGridHit()).t).toBe(0);
  });
});

describe("through an upright side", () => {
  test("the grid's own: level across a grid of 1s at 0.5 high, in at its first centre, the way out back along -x", () => {
    // n 3, unit cells from the origin: the cells span x 0.5 to 2.5; from x -1 that is 1.5 along
    const g: Grid = { heights: new Float64Array(9).fill(1), ox: 0, oz: 0, n: 3, res: 1 };
    const hit = castGrid(g, ray(-1, 0.5, 1, 1, 0, 0), 100, newGridHit());
    expect([hit.t, hit.nx, hit.ny, hit.nz]).toStrictEqual([1.5, -1, 0, 0]);
  });

  test("where a ramp meets a flat cell: under the flat cell's 2 at the shared side, over the ramp's 0.5 before it", () => {
    // rows along z: 0, 0, - / 2, 2, - / 2, 2, -. The first cell rises 0 to 2 along z; the second has
    // empty corners, so is flat at its highest, 2. Level along +x at 1 high and a quarter cell up z,
    // the ray is over the ramp's 0.5 and meets the flat cell's side at fx 1, 0.9 along from fx 0.1
    const g: Grid = { heights: Float64Array.of(0, 0, NONE, 2, 2, NONE, 2, 2, NONE), ox: 0, oz: 0, n: 3, res: 1 };
    expect(sample(g.heights, 0, 0, 3, 1, 1.4, 0.75)).toBeCloseTo(0.5, 12);
    expect(sample(g.heights, 0, 0, 3, 1, 1.6, 0.75)).toBe(2);
    const hit = castGrid(g, ray(0.6, 1, 0.75, 1, 0, 0), 100, newGridHit());
    expect(near([hit.t, hit.nx, hit.ny, hit.nz], [0.9, -1, 0, 0], 1e-12)).toBe(true);
    // and back the other way, down -x from over the flat cell at 2.5 high, nothing is entered: the
    // ramp's side meets it from below
    expect(castGrid(g, ray(1.9, 2.5, 0.75, -1, 0, 0), 100, newGridHit()).t).toBe(Infinity);
  });

  test("along -z into the grid's far side, the way out along +z", () => {
    const g: Grid = { heights: new Float64Array(9).fill(1), ox: 0, oz: 0, n: 3, res: 1 };
    const hit = castGrid(g, ray(1, 0.5, 4, 0, 0, -1), 100, newGridHit());
    expect([hit.t, hit.nx, hit.ny, hit.nz]).toStrictEqual([1.5, 0, 0, 1]);
  });
});

describe("across a cell at a slant", () => {
  test("a saddle, where the blend along the ray is a quadratic: the first of its two roots", () => {
    // corners 0, 1 / 1, 0: h = u + w - 2 u w. Along the diagonal u = w = s from the cell's corner,
    // down one for each one along: 1 - s = 2 s - 2 s^2, so (2 s - 1)(s - 1) = 0, first at s = 1/2,
    // where h is 1/2 and its slope 1 - 2 w = 0 along x and 1 - 2 u = 0 along z: flat
    const hit = castGrid(square(0, 1, 1, 0), ray(0.5, 1, 0.5, 1, -1, 1), 100, newGridHit());
    expect(near([hit.t, hit.nx, hit.ny, hit.nz], [0.5, 0, 1, 0], 1e-12)).toBe(true);
  });

  test("over generated grids and rays, the entry is on the sampled surface and every point before it over it", () => {
    const next = seededRandom(13);
    let hits = 0;
    for (let n = 0; n < 300; n++) {
      // a 6 x 6 grid of 0.1 cells, some corners empty
      const heights = Float64Array.from({ length: 36 }, () => (next() < 0.15 ? NONE : next()));
      const g: Grid = { heights, ox: 0, oz: 0, n: 6, res: 0.1 };
      // from over the grid's cells (centres 0.05 to 0.55) or a little off them, down and across: up to
      // 0.15 across for each 0.2 down
      const r = ray(next() * 0.6, 1.2, next() * 0.6, (next() - 0.5) * 0.3, -0.2 - next(), (next() - 0.5) * 0.3), far = 3;
      const hit = castGrid(g, r, far, newGridHit());
      const at = (t: number): [number, number, number] => { const p = r.at(t, new THREE.Vector3()); return [p.x, p.y, p.z]; };
      const top = (t: number): number => { const [x, , z] = at(t); return sample(heights, 0, 0, 6, 0.1, x, z); };
      const steps = Number.isFinite(hit.t) ? hit.t : far;
      for (let k = 0; k < 400; k++) {
        const t = (k / 400) * steps;
        expect(at(t)[1]).toBeGreaterThanOrEqual(top(t) - 1e-9);
      }
      if (Number.isFinite(hit.t)) {
        hits++;
        // on the surface, or at an upright side: the solid is entered there, just past it the ray is in
        const [, y] = at(hit.t);
        if (hit.ny > 0) expect(Math.abs(y - top(hit.t))).toBeLessThan(1e-9);
        else expect(y).toBeLessThan(top(hit.t + 1e-9) + 1e-9);
        expect(Math.hypot(hit.nx, hit.ny, hit.nz)).toBeCloseTo(1, 12);
      }
    }
    expect(hits).toBeGreaterThan(150);
  });
});

describe("rays that enter nothing", () => {
  test("over every cell, off the grid, short of the surface, into empty cells only, or up", () => {
    const g = square(1, 2, 3, 4);
    expect(castGrid(g, ray(1, 10, 1, 1, 0, 0), 100, newGridHit()).t).toBe(Infinity);
    expect(castGrid(g, ray(5, 0, 1, 0, -1, 0), 100, newGridHit()).t).toBe(Infinity);
    expect(castGrid(g, ray(1, 0, 5, 0, -1, 0), 100, newGridHit()).t).toBe(Infinity);
    expect(castGrid(g, ray(1, 10, 1, 0, -1, 0), 7, newGridHit()).t).toBe(Infinity);
    expect(castGrid(square(NONE, NONE, NONE, NONE), ray(1, 10, 1, 0, -1, 0), 100, newGridHit()).t).toBe(Infinity);
    expect(castGrid(g, ray(1, 3, 1, 0, 1, 0), 100, newGridHit()).t).toBe(Infinity);
    // past the grid along x and away from it
    expect(castGrid(g, ray(-1, 0, 1, -1, 0, 0), 100, newGridHit()).t).toBe(Infinity);
  });
});
