/** Box means preserve nonnegative samples and their finite support (board task 8323859c). */
import { expect, test } from "vitest";
import { blur } from "../src/grid.js";
import { held } from "../src/util.js";

const cases = [1, 4].flatMap(radius => [1, 2].flatMap(passes =>
  ["row", "column"].map(axis => ({ radius, passes, axis }))));

test.each(cases)("nonnegative finite support: radius $radius, $passes blurs, samples along a $axis", ({ radius, passes, axis }) => {
  const n = 8 * radius + 9, start = 2 * radius + 2;
  const x1 = start + (axis === "row" ? 1 : 0), z1 = start + (axis === "column" ? 1 : 0);
  let grid: Float64Array = new Float64Array(n * n);
  // These decimal samples expose cancellation when a rolling sum subtracts a departed sample.
  // The reference is their support, not a rounded sum copied from the implementation: a box mean
  // has positive weights within radius on each axis; repeating it adds those radii.
  grid[start * n + start] = 0.1;
  grid[z1 * n + x1] = 0.2;
  for (let pass = 0; pass < passes; pass++) grid = blur(grid, n, radius);
  const reach = passes * radius;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const value = held(grid[j * n + i], j * n + i, grid.length);
    const context = JSON.stringify({ radius, passes, axis, i, j, value });
    expect(value, context).toBeGreaterThanOrEqual(0);
    const first = Math.abs(i - start) <= reach && Math.abs(j - start) <= reach;
    const second = Math.abs(i - x1) <= reach && Math.abs(j - z1) <= reach;
    if (first || second) expect(value, context).toBeGreaterThan(0);
    else expect(value, context).toBe(0);
  }
});
