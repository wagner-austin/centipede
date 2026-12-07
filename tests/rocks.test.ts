/**
 * Rock meshes and their height envelope (src/rocks.ts): a worn rock's bump texture is mapped from its own
 * welded positions, u = 1.3 (x + y / 2) and v = 1.3 (z + y / 2), the planar map that tiles its bump 1.3
 * times a unit, sheared by height so a steep face is not one smear; the envelope of points placed by
 * hand, each ring the highest point at its radius or beyond, worked by hand; and rockTopAt reading the
 * ring under a point off a hand-written envelope.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { rockEnvelope, rockGeometry, rockTopAt, type Obstacle } from "../src/rocks.js";
import { makeNoise3 } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

test("a worn rock is welded, and its bump is mapped from each vertex's own position", () => {
  const g = rockGeometry(makeNoise3(5), seededRandom(5), 1, 2, { worn: true });
  const pos = g.getAttribute("position"), uv = g.getAttribute("uv");
  // welded: indexed, one uv for each of its vertices, and more corners than vertices
  expect(g.index?.count).toBeGreaterThan(pos.count);
  expect(uv.count).toBe(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    expect(uv.getX(i)).toBeCloseTo(1.3 * (x + y / 2), 5);
    expect(uv.getY(i)).toBeCloseTo(1.3 * (z + y / 2), 5);
  }
});

test("the envelope holds each ring's highest point at its radius or beyond", () => {
  // points 0, 0.125, 0.5 and 1 out (so the footprint is 1 across) at heights 1, 0.5, 2 and 3, every value
  // a binary fraction so each ring is found exactly: in 4 rings they fall in rings 0, 0, 2 and 3 (the
  // last ring closed at the edge), ring 1 holding none; each ring then takes the highest point of its
  // own and every ring further out: 3 for all four
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0, 0.125, 0.5, 0, 0, 2, -0.5, 0, 3, 1], 3));
  const { rMax, env } = rockEnvelope(g, 4);
  expect(rMax).toBe(1);
  expect([...env]).toStrictEqual([3, 3, 3, 3]);
  // the same points with the outermost lowered to 1.5: rings 2 and 1 take the 2 at 0.5 out, and ring 0
  // its own 1 against that 2
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0, 0.125, 0.5, 0, 0, 2, -0.5, 0, 1.5, 1], 3));
  expect([...rockEnvelope(g, 4).env]).toStrictEqual([2, 2, 2, 1.5]);
});

test("a rock's top over a point is its base plus the ring under the point, and none off its footprint", () => {
  // 3 across, its base at 2, three rings each 1 wide topped 5, 4 and 1 from the middle out
  const rock: Obstacle = { kind: "rock", x: 10, z: -5, y: 2, r: 3, env: Float32Array.of(5, 4, 1) };
  // the middle, 1.5 out (ring 1), 2.9 out (ring 2) and 3 out, on the footprint's edge and so off it
  const points: readonly (readonly [number, number])[] = [[10, -5], [11.5, -5], [10, -2.1], [13, -5]];
  expect(points.map(([x, z]) => rockTopAt(rock, x, z))).toStrictEqual([7, 6, 3, -Infinity]);
  // off it each other way: on its edge along z, where its part along x is nothing; 2.5 out along each
  // of x and z, so 3.54 out though under 3 along x; and 2.5 along -x and 1.5 along z, 2.92 out, on ring 2
  const more: readonly (readonly [number, number])[] = [[10, -2], [12.5, -2.5], [7.5, -3.5], [6.9, -5]];
  expect(more.map(([x, z]) => rockTopAt(rock, x, z))).toStrictEqual([-Infinity, -Infinity, 3, -Infinity]);
});
