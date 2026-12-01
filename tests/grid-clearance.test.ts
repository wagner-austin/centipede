/** Swept grid certificates checked against flat/affine surfaces and a hand-derived saddle. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { gridClearsTube } from "../src/grid-clearance.js";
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
