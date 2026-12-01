/**
 * Parts offered to the shared height-field reader (board task 8323859c). A stone with no body
 * height anywhere is redundant, but a zero reading at a query cannot hide nearby positive support.
 * These use real plateau grids and compare inclusion with their raw, nonnegative coefficients.
 */
import { describe, expect, test } from "vitest";
import { StoneField, stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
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
});
