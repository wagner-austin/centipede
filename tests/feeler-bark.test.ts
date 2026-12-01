/** Whole-tube contact against a box with hand-known planes, including its underside and deep interior. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { newBarkHit } from "../src/bark-nearest.js";
import { barkClear, restOnBark, turnFromBark } from "../src/feeler-bark.js";
import { TreeLayout } from "../src/tree-layout.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { boxMesh, tree } from "./tree-fixtures.js";

/** Exact binary scan coordinates, scaled by 100: x/z ±12.5, y 0..50. */
function box(): TreeLayout {
  return new TreeLayout([tree(standTree(buildScan("feeler box", boxMesh(-0.125, 0.125, 0, 0.5, -0.125, 0.125)), 0.75, 0))]);
}

test("accepts a whole interval whose real midpoint distance equals its Lipschitz clearance bound", () => {
  const wood = box(), p = new THREE.Vector3(13.28125, 25, 0), d = new THREE.Vector3(0, 0, 1);
  const len = 0.78125, gap = 0.390625, reach = gap + len / 2;
  // The x=12.5 face is exactly .78125 away. Division by the box's scale100 gives
  // binary scan coordinates .1328125 and .0078125, so this is a real boundary hit.
  const hit = wood.woodNearest(p.x, p.y, p.z + len / 2, reach, null, newBarkHit());
  expect(hit.gap).toBe(reach);
  expect(hit.x).toBe(12.5);
  expect(barkClear(wood, p, d, len, gap)).toBe(true);
  expect(barkClear(wood, new THREE.Vector3(12.75, 25, 0), d, len, gap)).toBe(false);
});

test("checks the whole article, including an interior crossing between clear endpoints", () => {
  const wood = box(), d = new THREE.Vector3(1, 0, 0);
  expect(barkClear(wood, new THREE.Vector3(13, 25, 0), d, 0.13, 0.005)).toBe(true);
  expect(barkClear(wood, new THREE.Vector3(12.506, 25, 0), d.clone().negate(), 0.13, 0.005)).toBe(false);
  expect(barkClear(wood, new THREE.Vector3(-13, 25, 0), d, 26, 0.005)).toBe(false);
  expect(barkClear(wood, new THREE.Vector3(0, 25, 0), d, 0.13, 0.005)).toBe(false);
  // Tangent outside the side and below the underside; the gap under wood is open.
  expect(barkClear(wood, new THREE.Vector3(12.506, 25, 0), new THREE.Vector3(0, 0, 1), 0.13, 0.005)).toBe(true);
  expect(barkClear(wood, new THREE.Vector3(0, -0.006, 0), d, 0.13, 0.005)).toBe(true);
  expect(barkClear(wood, new THREE.Vector3(12.502, 25, 0), new THREE.Vector3(0, 0, 1), 0.13, 0.005)).toBe(false);
});

test("projects contact out of a side or down from an underside, and leaves open air unchanged", () => {
  const wood = box(), side = new THREE.Vector3(12.498, 25, 0), under = new THREE.Vector3(0, 0.002, 0), far = new THREE.Vector3(30, 25, 0);
  expect(restOnBark(wood, side, 0.005)).toBe(true);
  expect(side.toArray()).toEqual([expect.closeTo(12.505, 9), 25, 0]);
  expect(restOnBark(wood, under, 0.005)).toBe(true);
  expect(under.toArray()).toEqual([0, expect.closeTo(-0.005, 9), 0]);
  expect(restOnBark(wood, far, 0.005)).toBe(false);
  expect(far.toArray()).toEqual([30, 25, 0]);
  expect(() => restOnBark(wood, new THREE.Vector3(0, 25, 0), 0.005)).toThrow("FEELER_DEEP_IN_WOOD");
});

test("turns tubes clear of side and underside without changing their unit direction length", () => {
  const wood = box();
  for (const [p, d] of [
    [new THREE.Vector3(12.51, 25, 0), new THREE.Vector3(-1, 0, 0)],
    [new THREE.Vector3(0, -0.01, 0), new THREE.Vector3(0, 1, 0)],
  ]) {
    if (p === undefined || d === undefined) throw new Error("MISSING_TUBE_FIXTURE");
    const clear = (v: THREE.Vector3): boolean => barkClear(wood, p, v, 0.13, 0.005);
    expect(clear(d)).toBe(false);
    turnFromBark(wood, p, d, 0.13, 0.005, clear);
    expect(clear(d)).toBe(true);
    expect(d.length()).toBeCloseTo(1, 12);
    for (let k = 0; k <= 32; k++) {
      const q = p.clone().addScaledVector(d, 0.13 * k / 32);
      expect(Math.max(Math.abs(q.x) - 12.5, -q.y, q.y - 50, Math.abs(q.z) - 12.5)).toBeGreaterThanOrEqual(0.004 - 1e-9);
    }
  }
  const inside = new THREE.Vector3(12.49, 25, 0), d = new THREE.Vector3(-1, 0, 0);
  expect(() => turnFromBark(wood, inside, d, 0.13, 0.005, v => barkClear(wood, inside, v, 0.13, 0.005))).toThrow("FEELER_BARK_BASE_NOT_CLEAR");
  expect(() => turnFromBark(wood, new THREE.Vector3(0, 25, 0), d, 0.13, 0.005, () => false)).toThrow("FEELER_DEEP_IN_WOOD");
});
