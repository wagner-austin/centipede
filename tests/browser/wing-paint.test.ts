/**
 * A wing outline's path (src/wing-paint.ts quadPath), read back by the canvas's own fill test: it starts at
 * the first point and runs a quadratic curve through each following pair, the first of the pair its
 * control and the second its end, then closes. A quadratic from a to b with control c passes, halfway,
 * through a / 4 + c / 2 + b / 4, so with the control lifted 1 off a chord, the curve's middle stands 1/2
 * off it: points between the two are inside, points past the middle outside.
 */
import { expect, test } from "vitest";
import { H, W, quadPath, type UV } from "../../src/wing-paint.js";

/** Whether (u, v) on the wing canvas is inside a path's fill. */
function inside(path: Path2D, u: number, v: number): boolean {
  const g = document.createElement("canvas").getContext("2d");
  if (g === null) throw new Error("NO_2D_CONTEXT: the browser gave no 2d canvas context");
  return g.isPointInPath(path, u * W, v * H);
}

test("runs a curve through each control to its end, and closes back to the start", () => {
  // from (0, 0) a curve with control (0.5, 1) to (1, 0), then closed along the chord v = 0: the curve's
  // middle is (0.5, 0.5), so (0.5, 0.4) is in the fill and (0.5, 0.6), under the control, is not
  const arch: readonly UV[] = [[0, 0], [0.5, 1], [1, 0]];
  expect([inside(quadPath(arch), 0.5, 0.4), inside(quadPath(arch), 0.5, 0.6)]).toStrictEqual([true, false]);
  // three straight sides, each control on its chord, through (1, 0), (1, 1) and (0, 1): the whole canvas,
  // so its middle and a point near each far corner are in the fill
  const square: readonly UV[] = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1]];
  const probes: readonly UV[] = [[0.5, 0.5], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]];
  expect(probes.map(([u, v]) => inside(quadPath(square), u, v))).toStrictEqual([true, true, true, true]);
});
