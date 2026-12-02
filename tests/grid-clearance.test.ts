/** Swept grid certificates checked against flat/affine surfaces and a hand-derived saddle. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { cellCuts, gridClearsTube } from "../src/grid-clearance.js";
import { NONE } from "../src/grid.js";
import type { Grid } from "../src/grid-cast.js";
import { seededRandom } from "../src/world/random.js";

const square = (a: number, b: number, c: number, d: number): Grid =>
  ({ heights: Float64Array.of(a, b, c, d), ox: 0, oz: 0, n: 2, res: 1 });

test("a rounded candidate index does not turn a point just outside a closed cell into contact", () => {
  const g: Grid = { heights: Float64Array.of(1, 1, 1, 1), ox: 0, oz: 0, n: 2, res: 0.02 };
  // Cell0 ends at .01+.02=.03. The next representable coordinate still divides by .02
  // to an index rounded into cell0, so the cell's own static overlap must reject that candidate.
  const outside = 0.030000000000000002, edge = 0.03;
  expect(outside).toBeGreaterThan(edge);
  expect(Math.ceil(outside / 0.02 - 0.5) - 1).toBe(0);
  for (const xAxis of [false, true]) {
    const point = new THREE.Vector3(xAxis ? outside : 0.02, 0, xAxis ? 0.02 : outside);
    expect(gridClearsTube(g, point, new THREE.Vector3(0, 1, 0), 0, 0)).toBe(true);
    point.set(xAxis ? edge : 0.02, 0, xAxis ? 0.02 : edge);
    expect(gridClearsTube(g, point, new THREE.Vector3(0, 1, 0), 0, 0)).toBe(false);
    // At a translated cell's zero edge, subtracting its origin rounds the immediately
    // preceding negative coordinate back into candidate0. The closed geometric edge is still0.
    const translated = { ...g, ox: -0.01, oz: -0.01 };
    point.set(xAxis ? -Number.MIN_VALUE : 0.01, 0, xAxis ? 0.01 : -Number.MIN_VALUE);
    expect(Math.floor((-Number.MIN_VALUE + 0.01) / 0.02 - 0.5)).toBe(0);
    expect(gridClearsTube(translated, point, new THREE.Vector3(0, 1, 0), 0, 0)).toBe(true);
    point.set(xAxis ? 0 : 0.01, 0, xAxis ? 0.01 : 0);
    expect(gridClearsTube(translated, point, new THREE.Vector3(0, 1, 0), 0, 0)).toBe(false);
  }
  // Rounding witnesses for cell-origin subtraction (origin - gap > edge + res and origin + gap < edge):
  // HI: ox = 0.1, res = 0.1, n = 3 -> cell i = 1 ends at 0.35; 0.35000000000000003 still rounds i0 = 1.
  const hiGrid: Grid = { heights: new Float64Array(9).fill(1), ox: 0.1, oz: 0.1, n: 3, res: 0.1 };
  expect(gridClearsTube(hiGrid, new THREE.Vector3(0.35000000000000003, 0, 0.2), new THREE.Vector3(0, 1, 0), 0, 0)).toBe(true);
  expect(gridClearsTube(hiGrid, new THREE.Vector3(0.35, 0, 0.2), new THREE.Vector3(0, 1, 0), 0, 0)).toBe(false);
  // LO: ox = -0.1, res = 0.02, n = 7 -> cell i = 5 starts at 0.009999999999999995; vLo rounds i1 = 5.
  const loHeights = new Float64Array(49).fill(NONE);
  for (let j = 0; j < 7; j++) for (let i = 5; i < 7; i++) loHeights[j * 7 + i] = 1;
  const loGrid: Grid = { heights: loHeights, ox: -0.1, oz: -0.1, n: 7, res: 0.02 };
  expect(gridClearsTube(loGrid, new THREE.Vector3(0.009999999999999993, 0, -0.05), new THREE.Vector3(0, 1, 0), 0, 0)).toBe(true);
  expect(gridClearsTube(loGrid, new THREE.Vector3(0.009999999999999995, 0, -0.05), new THREE.Vector3(0, 1, 0), 0, 0)).toBe(false);
});

test("a flat tube accepts equality and rejects penetration, including its base and finite endpoint", () => {
  const g = square(1, 1, 1, 1), p = new THREE.Vector3(0.75, 1.125, 0.75);
  expect(gridClearsTube(g, p, new THREE.Vector3(1, 0, 0), 0.5, 0.125)).toBe(true);
  expect(gridClearsTube(g, p.clone().add(new THREE.Vector3(0, -1e-8, 0)), new THREE.Vector3(0, 1, 0), 1, 0.125)).toBe(false);
  expect(gridClearsTube(g, p, new THREE.Vector3(0, 1, 0), 0, 0.125)).toBe(true);
  expect(gridClearsTube(g, p.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0), 1, 0.125)).toBe(true);
  expect(gridClearsTube(g, p.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0), 1.001, 0.125)).toBe(false);
});

test("a tube's width reaches raised cell sides that its centreline misses", () => {
  const g = square(1, 1, 1, 1), p = new THREE.Vector3(0.375, 0.75, 0.75), d = new THREE.Vector3(0, 0, 1);
  expect(gridClearsTube(g, p, d, 0.5, 0.125)).toBe(false);
  expect(gridClearsTube(g, p.clone().add(new THREE.Vector3(-1e-8, 0, 0)), d, 0.5, 0.125)).toBe(true);
  // The finite endpoint only touches the closed corner, a zero-duration intersection.
  const a = new THREE.Vector3(0.25, 0.75, 0.25), diagonal = new THREE.Vector3(1, 0, 1);
  expect(gridClearsTube(g, a, diagonal, 0.125, 0.125)).toBe(false);
  expect(gridClearsTube(g, a, diagonal, 0.124, 0.125)).toBe(true);
});

test("partial cells retain their flat maximum and empty cells add no surface", () => {
  const p = new THREE.Vector3(0.75, 1.5, 0.75), d = new THREE.Vector3(0.25, 0, 0.25);
  expect(gridClearsTube(square(1, NONE, 2, 1), p, d, 1, 0.125)).toBe(false);
  expect(gridClearsTube(square(NONE, NONE, NONE, NONE), p, d, 1, 0.125)).toBe(true);
  expect(gridClearsTube(square(1, NONE, 2, 1), new THREE.Vector3(0.75, 2.125, 0.75), d, 1, 0.125)).toBe(true);
});

test("a saddle's interior maximum is checked between the clipping events", () => {
  // h(u,w)=u+w-2uw. On the diagonal its maximum is1/2; a square of half-width .1
  // raises that maximum to .5+2*.1^2=.52 at opposite square corners around u=w=.5.
  const g = square(0, 1, 1, 0), d = new THREE.Vector3(1, 0, 1);
  expect(gridClearsTube(g, new THREE.Vector3(0.5, 0.49, 0.5), d, 1, 0)).toBe(false);
  expect(gridClearsTube(g, new THREE.Vector3(0.5, 0.51, 0.5), d, 1, 0)).toBe(true);
  expect(gridClearsTube(g, new THREE.Vector3(0.5, 0.619999, 0.5), d, 1, 0.1)).toBe(false);
  expect(gridClearsTube(g, new THREE.Vector3(0.5, 0.620001, 0.5), d, 1, 0.1)).toBe(true);
});

test("translated affine cells keep their whole tube clear and reject a known point below it", () => {
  const next = seededRandom(149);
  for (let i = 0; i < 120; i++) {
    const ox = 200 * next() - 100, oz = 200 * next() - 100, a = next(), bx = next() - 0.5, bz = next() - 0.5;
    const g: Grid = { heights: Float64Array.of(a, a + bx, a + bz, a + bx + bz), ox, oz, n: 2, res: 1 };
    const gap = 0.01 + next() * 0.1, top = a + Math.max(0, bx) + Math.max(0, bz);
    const p = new THREE.Vector3(ox + 0.6, top + gap + 0.01, oz + 0.6), d = new THREE.Vector3(0.8, 0, 0.8);
    expect(gridClearsTube(g, p, d, 1, gap)).toBe(true);
    expect(gridClearsTube(g, p.clone().add(d), d.clone().negate(), 1, gap)).toBe(true);
    // At the cell centre the affine height is a+(bx+bz)/2, without consulting the implementation.
    const buried = new THREE.Vector3(ox + 1, a + (bx + bz) / 2 + gap - 0.001, oz + 1);
    expect(gridClearsTube(g, buried, new THREE.Vector3(0, 1, 0), 0.25, gap)).toBe(false);
  }
});

test("a diagonal segment passing outside a cell corner with disjoint x and z intervals clears it", () => {
  // Single cell [0, 1] x [0, 1] at height 10. Segment from (-0.5, 0, 1.4) along (1, 0, 1) crosses
  // x in [-0.1, 1.1] for t in [0.4, 1.6] and z in [-0.1, 1.1] for t in [-1.5, -0.3] -> lo > hi.
  const g = square(10, 10, 10, 10);
  expect(gridClearsTube(g, new THREE.Vector3(-0.5, 0, 1.4), new THREE.Vector3(1, 0, 1), 2, 0.1)).toBe(true);
});

test("cellCuts returns sorted unique interior clipping times and skips static or out-of-range axes", () => {
  // Cell [1, 3] x [2, 4] (res = 2), gap = 0.25 -> targets x in {1.25, 2.75}, z in {2.25, 3.75}.
  // Moving from (0.25, 0, 1.75) along (1, 0, 2) on [0, 2]:
  // x cuts at t = 1, 2.5 (only 1 strictly in (0, 2)); z cuts at t = 0.25, 1 (both in (0, 2), z < x unsorted).
  const p = new THREE.Vector3(0.25, 0, 1.75), d = new THREE.Vector3(1, 0, 2);
  expect(cellCuts(0, 2, p, d, 0.25, 1, 2, 2)).toStrictEqual([0, 0.25, 1, 1, 2]);
  // Cuts landing exactly on lo or hi are excluded, and a zero-rate axis adds no cuts.
  expect(cellCuts(0.25, 1, p, new THREE.Vector3(0, 0, 2), 0.25, 1, 2, 2)).toStrictEqual([0.25, 1]);
  // Out-of-range cuts (t < lo or t > hi) are omitted.
  expect(cellCuts(0.5, 0.9, p, d, 0.25, 1, 2, 2)).toStrictEqual([0.5, 0.9]);
});

test("non-unit resolution, static far-edge overlap, negative-rate entry, asymmetric saddles, and multi-cell bounds", () => {
  // Non-unit res = 0.5 on a sloped cell [0.25, 0.75] x [0.25, 0.75] with heights (0, 1, 2, 3):
  // at cell centre (0.5, 0.5), u = w = 0.5 so h = 1.5.
  const fine: Grid = { heights: Float64Array.of(0, 1, 2, 3), ox: 0, oz: 0, n: 2, res: 0.5 };
  expect(gridClearsTube(fine, new THREE.Vector3(0.5, 1.5, 0.5), new THREE.Vector3(0, 1, 0), 0.5, 0)).toBe(true);
  expect(gridClearsTube(fine, new THREE.Vector3(0.5, 1.49, 0.5), new THREE.Vector3(0, 1, 0), 0.5, 0)).toBe(false);
  // Non-unit rate = 2 approaching the cell's low edge and high edge along x.
  expect(gridClearsTube(fine, new THREE.Vector3(0, 0.5, 0.5), new THREE.Vector3(2, 0, 0), 0.1, 0.05)).toBe(false);
  expect(gridClearsTube(fine, new THREE.Vector3(0, 0.5, 0.5), new THREE.Vector3(2, 0, 0), 0.09, 0.05)).toBe(true);
  expect(gridClearsTube(fine, new THREE.Vector3(1, 0.5, 0.5), new THREE.Vector3(-2, 0, 0), 0.1, 0.05)).toBe(false);
  expect(gridClearsTube(fine, new THREE.Vector3(1, 0.5, 0.5), new THREE.Vector3(-2, 0, 0), 0.09, 0.05)).toBe(true);

  // Static axis (rate === 0) just past the +x cell edge: origin - gap <= edge + res overlaps, origin + gap > edge + res.
  const flat = square(1, 1, 1, 1);
  expect(gridClearsTube(flat, new THREE.Vector3(1.55, 0.5, 1.0), new THREE.Vector3(0, 0, 1), 0.1, 0.1)).toBe(false);
  expect(gridClearsTube(flat, new THREE.Vector3(1.65, 0.5, 1.0), new THREE.Vector3(0, 0, 1), 0.1, 0.1)).toBe(true);

  // Exact tangent on a saddle (f0 - B^2/(4A) === 0) is accepted; asymmetric saddles test both (+gap,-gap) and (-gap,+gap) corners.
  expect(gridClearsTube(square(0, 1, 1, 0), new THREE.Vector3(0.5, 0.5, 0.5), new THREE.Vector3(1, 0, 1), 1, 0)).toBe(true);
  // Slanted asymmetric saddle where f0 !== f1 and only one corner dips strictly below zero at the interior vertex.
  // For square(0, 1.2, 1.0, 0), h(u, w) = 1.2 u + 1.0 w - 2.2 u w; with gap = 0.1 along (1, 0.2, 1):
  // corner (+gap, -gap) reaches max height > (-gap, +gap) inside the cell.
  const asymA = square(0, 1.2, 1.0, 0), asymB = square(0, 1.0, 1.2, 0);
  // Hand-computed peak of (h + gap - d.y * t) along p=(0.5, y, 0.5), d=(1, 0.2, 1), gap=0.1:
  // For asymA corner (+0.1, -0.1) at u=t+0.1, w=t-0.1: h = 1.2(t+0.1)+1(t-0.1)-2.2(t^2-0.01) = 0.042 + 2.2t - 2.2t^2.
  // Subtract d.y*t = 0.2t -> 0.042 + 2t - 2.2t^2; peak at t = 1/2.2, val = 0.042 + 1/2.2 = 0.49654545...; + gap 0.1 = 0.59654545...
  expect(gridClearsTube(asymA, new THREE.Vector3(0.5, 0.596, 0.5), new THREE.Vector3(1, 0.2, 1), 1, 0.1)).toBe(false);
  expect(gridClearsTube(asymA, new THREE.Vector3(0.5, 0.597, 0.5), new THREE.Vector3(1, 0.2, 1), 1, 0.1)).toBe(true);
  // Symmetrically for asymB corner (-0.1, +0.1) has the exact same peak height.
  expect(gridClearsTube(asymB, new THREE.Vector3(0.5, 0.596, 0.5), new THREE.Vector3(1, 0.2, 1), 1, 0.1)).toBe(false);
  expect(gridClearsTube(asymB, new THREE.Vector3(0.5, 0.597, 0.5), new THREE.Vector3(1, 0.2, 1), 1, 0.1)).toBe(true);

  // Concave-down clearance (A < 0) where f0 > 0, fm > 0, and f1 < 0: the vertex is a maximum, so f1 < 0 must catch it.
  // For square(1, 0, 0, 1), h(u, u) = 1 - 2u + 2u^2: from u=0.25 (h=0.625) to u=1 (h=1) at y=0.7, f0=+0.075, fm=+0.16875, f1=-0.3.
  expect(gridClearsTube(square(1, 0, 0, 1), new THREE.Vector3(0.75, 0.7, 0.75), new THREE.Vector3(0.75, 0, 0.75), 1, 0)).toBe(false);

  // Coarse grid (res = 2 > 1) catches / g.res mutated to * g.res in i0 and j0.
  const coarseHeights = new Float64Array(25).fill(0);
  for (const [ci, cj] of [[2, 2], [3, 2], [2, 3], [3, 3]] as const) coarseHeights[cj * 5 + ci] = 2;
  const coarse: Grid = { heights: coarseHeights, ox: 0, oz: 0, n: 5, res: 2 };
  expect(gridClearsTube(coarse, new THREE.Vector3(5.5, 1.0, 5.5), new THREE.Vector3(0, 1, 0), 0, 0.1)).toBe(false);

  // Partial cell (1, 1) at flat height 2 bordered by full flat-0 cells on j = 2 catches Math.min(p.z, ez) - gap -> + gap in j0.
  const stepZ = new Float64Array(25).fill(0);
  stepZ[1 * 5 + 1] = 2;
  stepZ[1 * 5 + 2] = NONE;
  const stepGrid: Grid = { heights: stepZ, ox: 0, oz: 0, n: 5, res: 1 };
  expect(gridClearsTube(stepGrid, new THREE.Vector3(2.0, 1.0, 2.6), new THREE.Vector3(0, 1, 0), 0, 0.15)).toBe(false);

  // Empty cell contributes nothing even when the segment passes below NONE.
  expect(gridClearsTube(square(NONE, NONE, NONE, NONE), new THREE.Vector3(1, NONE - 10, 1), new THREE.Vector3(0, 1, 0), 1, 0.1)).toBe(true);

  // Multi-cell grid (n = 5, res = 0.5) with a single raised plateau over cell (2, 2) = [1.25, 1.75] x [1.25, 1.75].
  const heights = new Float64Array(25).fill(0);
  for (const [ci, cj] of [[2, 2], [3, 2], [2, 3], [3, 3]] as const) heights[cj * 5 + ci] = 2;
  const multi: Grid = { heights, ox: 0, oz: 0, n: 5, res: 0.5 };
  // Segments grazing each of the 4 sides of cell (2, 2) via gap = 0.2, moving in +x/+z and -x/-z.
  expect(gridClearsTube(multi, new THREE.Vector3(1.1, 1.0, 1.5), new THREE.Vector3(-0.2, 0, 0), 1, 0.2)).toBe(false);
  expect(gridClearsTube(multi, new THREE.Vector3(1.9, 1.0, 1.5), new THREE.Vector3(0.2, 0, 0), 1, 0.2)).toBe(false);
  expect(gridClearsTube(multi, new THREE.Vector3(1.5, 1.0, 1.1), new THREE.Vector3(0, 0, -0.2), 1, 0.2)).toBe(false);
  expect(gridClearsTube(multi, new THREE.Vector3(1.5, 1.0, 1.9), new THREE.Vector3(0, 0, 0.2), 1, 0.2)).toBe(false);
  // Segment moving along -z into cell (2, 2) from z = 2.2 to z = 1.6.
  expect(gridClearsTube(multi, new THREE.Vector3(1.5, 1.0, 2.2), new THREE.Vector3(0, 0, -1), 0.6, 0.05)).toBe(false);
});
