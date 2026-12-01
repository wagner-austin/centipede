/**
 * A part adding no height anywhere cannot change the nearest surface (board task 8323859c).
 * The frozen queries are the first divergent real Surface.nearest inputs in fleet f18c19dc:
 * one double apart in z. A wholly buried real stone supplies a redundant terrain part, so this
 * isolates the search from the world's placement and from the feelers' clock.
 */
import { describe, expect, test } from "vitest";
import { FieldNearest, PROJECTION_STEPS, type FieldNearestHit } from "../src/field-nearest.js";
import { StoneField, stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { R, plateau } from "./cast-fixtures.js";

const X = -0.6843412840589553, Y = 0.4665519941965034;
const Z = [2.0552660535199605, 2.055266053519961] as const;
const hit = (): FieldNearestHit => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, gap: 0 });

/**
 * Independent reference: minimize half the squared distance to the three analytic terrain terms.
 * Its Hessian is I + grad(f) grad(f)^T + (f - Y) Hessian(f), bounded below by
 * 1 - (abs(Y) + 0.255) * 0.1255846955451774 = 0.9093841124888165 > 0 everywhere.
 * Eight Newton steps using that analytic 2x2 Hessian give the unique minimizer below, residual
 * 1.21e-17 in double arithmetic. This is a numerical reference, not a sub-ulp error certificate.
 * Codex independent review, board messages 6505/6509, 2026-11-29. The other z changes it by 4e-16.
 * The 1e-10 point/normal accuracy budget is one fifth of the clock consumer's 5e-10 comparison
 * threshold, leaving room for its downstream frame arithmetic; it is not inferred from the
 * search's existing 1e-9 step stopping criterion. The latter alone does not bound normal error.
 */
const FOOT = [-0.6922635234192861, 0.12665883300575223, 2.0584972027806114] as const;
const NORMAL = [0.023300647238340362, 0.9996833328827115, -0.00950335702728731] as const;

describe("a redundant stone part at the clock's frozen query", () => {
  test.each([false, true])("buried stone present %s: the point and normal agree with the independent terrain minimum", buried => {
    const field = new StoneField();
    if (buried) {
      const stone = field.add(stoneShape(plateau, R), X, terrainHeight(X, Z[0]) - 10, Z[0]);
      // Every spline coefficient is zero, hence its contribution is identically zero, not only at
      // the query or returned point. The nearest of this field is exactly the terrain's.
      expect(stone.body.every(v => v === 0)).toBe(true);
    }
    const reused = new FieldNearest(field, PROJECTION_STEPS);
    for (const z of Z) for (const search of [reused, new FieldNearest(field, PROJECTION_STEPS)]) {
      const got = search.find(X, Y, z, hit());
      const context = JSON.stringify({ buried, z, got });
      expect(Math.hypot(got.x - FOOT[0], got.y - FOOT[1], got.z - FOOT[2]), context).toBeLessThan(1e-10);
      expect(Math.hypot(got.nx - NORMAL[0], got.ny - NORMAL[1], got.nz - NORMAL[2]), context).toBeLessThan(1e-10);
    }
  });
});
