/**
 * Parts offered to the shared height-field reader (board task 8323859c). A stone with no body
 * height anywhere is redundant, but a zero reading at a query cannot hide nearby positive support.
 * These use real plateau grids and compare inclusion with their raw, nonnegative coefficients.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { StoneField, newStoneHit, stoneShape } from "../src/stones.js";
import { TERRAIN_BEND, terrainHeight } from "../src/terrain.js";
import { held } from "../src/util.js";
import { R, plateau } from "./cast-fixtures.js";

const shape = stoneShape(plateau, R);

describe("a stone's nonzero support", () => {
  test("an entirely buried stone offers no part even inside its body-grid square", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0) - 10, 0);
    expect(s.body.every(v => v === 0)).toBe(true);
    for (const r of [0, 0.03, 0.35, 2]) expect(field.within(0, 0, r, [])).toStrictEqual([]);
  });

  test("a zero centre reading cannot remove the part when positive support lies within the disc", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    // The first column lies beyond the blurred ramp; the disc extends from it to the plateau.
    const x = s.box + 0.015, z = 0, r = -x + 0.03;
    expect(field.partAt(s, x, z, { y: 0, sx: 0, sz: 0 }).y).toBe(terrainHeight(x, z));
    expect(field.body(0, 0)).toBeGreaterThan(terrainHeight(0, 0));
    expect(field.within(x, z, r, [])).toContain(s);
    // Nor can the grid's boundary exclude a disc centred just outside it that reaches the plateau.
    expect(field.within(s.box - 0.03, z, -s.box + 0.06, [])).toContain(s);
  });

  test("positive spline coefficients remain reachable through their support, including off their cell centres", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    // spline clips at the grid square. Nonnegative coefficients and a zero outer row/column
    // guarantee every positive coefficient's full 1.5-cell support lies inside that square.
    for (let j = 0; j < s.nB; j++) for (let i = 0; i < s.nB; i++) {
      const coefficient = held(s.body[j * s.nB + i], j * s.nB + i, s.body.length);
      const context = JSON.stringify({ i, j, coefficient, n: s.nB });
      expect(coefficient, context).toBeGreaterThanOrEqual(0);
      if (i === 0 || j === 0 || i === s.nB - 1 || j === s.nB - 1) expect(coefficient, context).toBe(0);
    }
    let points = 0;
    for (let j = 0; j < s.nB; j++) for (let i = 0; i < s.nB; i++) {
      if (held(s.body[j * s.nB + i], j * s.nB + i, s.body.length) <= 0) continue;
      const cx = s.box + (i + 0.5) * 0.03, cz = s.boz + (j + 0.5) * 0.03;
      // Quadratic basis weights are positive at these offsets strictly inside the 1.5-cell
      // support. One positive coefficient proves positive spline height without reading spline.
      for (const [dx, dz] of [[0, 0], [-0.04, 0.04], [0.04, -0.04]] as const) {
        const x = cx + dx, z = cz + dz;
        const context = JSON.stringify({ i, j, coefficient: s.body[j * s.nB + i], x, z,
          box: s.box, boz: s.boz, n: s.nB, dx, dz });
        expect(field.within(x, z, 0, []), context).toContain(s);
        // A disc tangent to this positive point must retain it as well.
        expect(field.within(x + 0.06, z, 0.06, []), context).toContain(s);
        points++;
      }
    }
    expect(points).toBeGreaterThan(100);
  });

  test("riseWithin and fallWithin return TERRAIN_BEND for base and add stone curvature bounds for a stone", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    expect(field.riseWithin(null, 0, 0, 0.5)).toBe(TERRAIN_BEND);
    expect(field.fallWithin(null, 0, 0, 0.5)).toBe(TERRAIN_BEND);
    expect(field.riseWithin(s, 0, 0, 0.5)).toBeGreaterThan(TERRAIN_BEND);
    expect(field.fallWithin(s, 0, 0, 0.5)).toBeGreaterThan(TERRAIN_BEND);

    // partAt(null, x, z, out) returns the bare soil height and slope
    const soil = field.partAt(null, 1.5, -2.5, { y: 0, sx: 0, sz: 0 });
    expect(soil.y).toBeCloseTo(terrainHeight(1.5, -2.5), 12);
    const e = 1e-6;
    expect(soil.sx).toBeCloseTo((terrainHeight(1.5 + e, -2.5) - terrainHeight(1.5 - e, -2.5)) / (2 * e), 6);
    expect(soil.sz).toBeCloseTo((terrainHeight(1.5, -2.5 + e) - terrainHeight(1.5, -2.5 - e)) / (2 * e), 6);
  });

  test("castTop returns the nearest hit across multiple stones and Infinity on a miss", () => {
    const field = new StoneField();
    const y0 = terrainHeight(0, 0), y3 = terrainHeight(3, 0);
    const farStone = field.add(shape, 3, y3, 0);
    const nearStone = field.add(shape, 0, y0, 0);
    const hit = newStoneHit();

    // ray from (-2, y0 + 0.1, 0) along +x enters nearStone before farStone
    const ray = new THREE.Ray(new THREE.Vector3(-2, y0 + 0.1, 0), new THREE.Vector3(1, 0, 0));
    field.castTop(ray, 10, hit);
    expect(hit.stone).toBe(nearStone);
    expect(hit.t).toBeGreaterThan(1);
    expect(hit.t).toBeLessThan(2);
    expect(hit.nx).toBeCloseTo(-1, 6);
    expect([hit.ny, hit.nz]).toStrictEqual([0, 0]);

    // ray from above hits the plateau top with +y normal
    const down = new THREE.Ray(new THREE.Vector3(3, y3 + 1, 0), new THREE.Vector3(0, -1, 0));
    field.castTop(down, 5, hit);
    expect(hit.stone).toBe(farStone);
    expect(hit.t).toBeCloseTo(1 - 0.15, 3);
    expect([hit.nx + 0, hit.ny + 0, hit.nz + 0]).toStrictEqual([0, 1, 0]);

    // ray too short to reach any stone misses with t = Infinity, stone = null
    field.castTop(new THREE.Ray(new THREE.Vector3(-5, y0 + 0.1, 0), new THREE.Vector3(1, 0, 0)), 1, hit);
    expect(hit.t).toBe(Infinity);
    expect(hit.stone).toBeNull();
  });
});
