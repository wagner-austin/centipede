/**
 * terrain.ts's soil read for its rise (board task 389b1076): terrainRise against the soil's slope
 * differentiated by hand (terrain-hand.ts), over generated points and directions, and within the
 * bound on the slope.
 */
import { expect, test } from "vitest";
import { TERRAIN_SLOPE, terrainRise } from "../src/terrain.js";
import { seededRandom } from "../src/world/random.js";
import { slope } from "./terrain-hand.js";

test("over generated points and directions, the rise is the slope worked by hand along the direction, and no steeper than TERRAIN_SLOPE", () => {
  const rnd = seededRandom(1129);
  let worst = 0, steepest = 0;
  for (let n = 0; n < 2000; n++) {
    const x = (rnd() - 0.5) * 4000, z = (rnd() - 0.5) * 4000, a = rnd() * 2 * Math.PI, len = rnd() * 3;
    const dx = len * Math.cos(a), dz = len * Math.sin(a), [sx, sz] = slope(x, z), rise = terrainRise(x, z, dx, dz);
    worst = Math.max(worst, Math.abs(rise - (sx * dx + sz * dz)));
    steepest = Math.max(steepest, Math.abs(rise) / len);
  }
  // the two sum the same terms in another order: they differ by rounding alone
  expect(worst).toBeLessThan(1e-15);
  expect(steepest).toBeLessThanOrEqual(TERRAIN_SLOPE);
  expect(steepest).toBeGreaterThan(0.5 * TERRAIN_SLOPE);
});

test("along a direction of no length the soil rises nothing, and along x or z alone as its slope that way", () => {
  expect(terrainRise(3, 7, 0, 0)).toBe(0);
  const [sx, sz] = slope(3, 7);
  expect(terrainRise(3, 7, 1, 0)).toBeCloseTo(sx, 15);
  expect(terrainRise(3, 7, 0, -2)).toBeCloseTo(-2 * sz, 15);
});
