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

test("certifies nearby clear articles from the Lipschitz lower bound, rejects oblique hits immediately, and bounds turnFromBark work", () => {
  const wood = box();
  const find = wood.woodNearest.bind(wood);
  let calls = 0;
  wood.woodNearest = (x, y, z, reach, field, out): ReturnType<typeof find> => { calls++; return find(x, y, z, reach, field, out); };

  // Low beside the box under CONTACT_CAP, mayHoldWood certifies clear tubes and endpoints with zero woodNearest queries.
  expect(barkClear(wood, new THREE.Vector3(14, 1, 0), new THREE.Vector3(0, 0, 1), 0.13, 0.005)).toBe(true);
  expect(restOnBark(wood, new THREE.Vector3(14, 1, 0), 0.005)).toBe(false);
  expect(calls).toBe(0);

  // First clear query past the reach seeds lastSigned via insideWood; the adjacent article reuses it with 0 searches.
  expect(barkClear(wood, new THREE.Vector3(13.5, 25, 0), new THREE.Vector3(0, 0, 1), 0.13, 0.005)).toBe(true);
  const afterFirst = calls;
  expect(barkClear(wood, new THREE.Vector3(13.5, 25, 0.13), new THREE.Vector3(0, 0, 1), 0.13, 0.005)).toBe(true);
  expect(calls).toBe(afterFirst);

  // An oblique article aimed straight into the x = 12.5 face is rejected directly against the triangle hash with zero woodNearest queries.
  calls = 0;
  expect(barkClear(wood, new THREE.Vector3(12.56, 25, 0), new THREE.Vector3(-1, 0, 0), 0.1, 0.005)).toBe(false);
  expect(calls).toBe(0);

  // A short sub-tolerance interval whose midpoint is in [gap - TOLERANCE, gap - TOLERANCE + half) is rejected at the leaf,
  // and a longer interval passing that same corner rejects in its left recursive child before checking its right child.
  expect(barkClear(wood, new THREE.Vector3(12.5042, 25, 0), new THREE.Vector3(0, 0, 1), 0.001, 0.005)).toBe(false);
  expect(barkClear(wood, new THREE.Vector3(12.5042, 25, 12.49), new THREE.Vector3(0, 0, 1), 0.02, 0.005)).toBe(false);

  // A tube angling away from the face recurses into a far sub-interval that returns Infinity without re-querying insideWood.
  const angled = new THREE.Vector3(1, 0, 1).normalize();
  expect(barkClear(wood, new THREE.Vector3(12.506, 25, 0), angled, 0.2, 0.005)).toBe(true);

  // Branch-and-bound pruning in turnFromBark avoids searching all 5 x 16 = 80 candidates when an early direction already gives a small turn.
  const p = new THREE.Vector3(12.51, 25, 0), dir = new THREE.Vector3(-0.3, 0, 1).normalize();
  let clearCalls = 0;
  turnFromBark(wood, p, dir, 0.13, 0.005, v => { clearCalls++; return barkClear(wood, p, v, 0.13, 0.005); });
  expect(barkClear(wood, p, dir, 0.13, 0.005)).toBe(true);
  expect(clearCalls).toBeLessThan(40);
});

test("handles zero-length segments, out-of-bounds segments, edge grazes, and deeper-than-gap bark release", () => {
  const wood = box();
  // Zero-length segment near face (blocked), clear outside corner within AABB (direct woodSegmentClear), and clear outside
  expect(barkClear(wood, new THREE.Vector3(12.502, 25, 0), new THREE.Vector3(0, 0, 1), 0, 0.005)).toBe(false);
  expect(wood.woodSegmentClear(12.504, 25, 12.504, 12.504, 25, 12.504, 0.005)).toBe(true);
  expect(barkClear(wood, new THREE.Vector3(12.6, 25, 0), new THREE.Vector3(0, 0, 1), 0, 0.005)).toBe(true);
  // Short segment aimed straight at the x = 12.5 face without reaching it (forward ray intersects past u = 1)
  expect(barkClear(wood, new THREE.Vector3(12.52, 25, 0), new THREE.Vector3(-1, 0, 0), 0.01, 0.005)).toBe(true);
  // Segment past the box's vertical bounds
  expect(barkClear(wood, new THREE.Vector3(0, 55, 0), new THREE.Vector3(1, 0, 0), 1, 0.005)).toBe(true);
  // Segment running diagonally past the vertical corner edge (12.5, y, 12.5) with both endpoints clear
  const cornerStart = new THREE.Vector3(12.52, 25, 12.48), cornerDir = new THREE.Vector3(-1, 0, 1).normalize();
  expect(barkClear(wood, cornerStart, cornerDir, 0.06, 0.015)).toBe(false);
  // Segment parallel to a box edge, slightly outside gap (exercises parallel edge branch)
  expect(barkClear(wood, new THREE.Vector3(12.508, 25, 12.508), new THREE.Vector3(0, 1, 0), 0.2, 0.005)).toBe(true);
  // Point buried deeper than gap (0.05 inside wood, gap=0.005): restOnBark expands reach to release it cleanly
  const buried = new THREE.Vector3(12.45, 25, 0);
  expect(restOnBark(wood, buried, 0.005)).toBe(true);
  expect(buried.x).toBeCloseTo(12.505, 6);
  // Point just outside gap (0.02 away, gap=0.005): restOnBark returns false without moving
  const clearPt = new THREE.Vector3(12.52, 25, 0);
  expect(restOnBark(wood, clearPt, 0.005)).toBe(false);
  expect(clearPt.x).toBe(12.52);
});

test("turnFromBark falls back to the tangent ring and world up when an overhang meets a floor", () => {
  const wood = box();
  // Base hangs 0.01 below the box underside (y = 0, out = (0, -1, 0)) while a floor blocks any
  // downward direction (v.y < -0.02). All five primary cone directions around out = (0, -1, 0)
  // dip into the floor, while the horizontal tangent ring clears both the underside and the floor.
  const p = new THREE.Vector3(0, -0.01, 0);
  const d = new THREE.Vector3(0, 1, 0);
  const clear = (v: THREE.Vector3): boolean => v.y >= -0.02 && barkClear(wood, p, v, 0.13, 0.005);
  expect(clear(d)).toBe(false);
  turnFromBark(wood, p, d, 0.13, 0.005, clear);
  expect(clear(d)).toBe(true);
  expect(d.length()).toBeCloseTo(1, 12);
  expect(d.y).toBeGreaterThanOrEqual(-0.02);
});

test("restOnBark relaxes across multiple passes to clear both faces of a concave branch crotch", () => {
  // Two boxes meeting at an inside 90-degree corner at (x = 12.5, z = 12.5):
  // Box A covers x in [-12.5, 12.5], z in [-12.5, 37.5]; Box B covers x in [-12.5, 37.5], z in [-12.5, 12.5].
  const crotch = new TreeLayout([
    tree(standTree(buildScan("wall-x", boxMesh(-0.125, 0.125, 0, 0.5, -0.125, 0.375)), 0.75, 0)),
    tree(standTree(buildScan("wall-z", boxMesh(-0.125, 0.375, 0, 0.5, -0.125, 0.125)), 0.75, 0)),
  ]);
  const p = new THREE.Vector3(12.501, 25, 12.502);
  expect(restOnBark(crotch, p, 0.005)).toBe(true);
  expect(p.x).toBeGreaterThanOrEqual(12.505 - 1e-6);
  expect(p.z).toBeGreaterThanOrEqual(12.505 - 1e-6);
  expect(crotch.woodGap(p.x, p.y, p.z)).toBeGreaterThanOrEqual(0.005 - 1e-6);
});
