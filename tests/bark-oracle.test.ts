import * as THREE from "three";
import { expect, test } from "vitest";
import { BarkOracle, closestOnTriangle } from "./browser/bark-oracle.js";

test("a cached bark neighborhood sees newly indexed nearer geometry and preserves earlier answers", () => {
  const oracle = new BarkOracle(), p = new THREE.Vector3(0, 0.5, 0);
  const plane = (height: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2).translate(0, height, 0));
    mesh.name = "tree:0,0:trunk-low:0";
    mesh.userData["component"] = "trunk";
    return mesh;
  };
  expect(oracle.nearest(p, 2, -Infinity)).toStrictEqual([]);
  const ground = plane(0);
  oracle.index([ground]);
  const previous = oracle.nearest(p, 2, -Infinity);
  expect(previous.map(n => n.distance)).toStrictEqual([0.5]);
  expect(oracle.inside(p, 0.02)).toBeNull();
  oracle.index([ground, plane(0.75)]);
  expect(oracle.triangles).toBe(4);
  expect(oracle.nearest(p, 2, -Infinity).map(n => n.distance)).toStrictEqual([0.25]);
  expect(oracle.inside(p, 0.02)).toBe("tree:0,0:trunk");
  expect(previous.map(n => n.distance)).toStrictEqual([0.5]);
});

test("closest triangle points remain independent across vertex, edge and interior queries", () => {
  const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(2, 0, 0), c = new THREE.Vector3(0, 2, 0);
  const cases = [
    { p: [-1, -1, 1], expected: [0, 0, 0] },
    { p: [3, -1, 1], expected: [2, 0, 0] },
    { p: [-1, 3, 1], expected: [0, 2, 0] },
    { p: [1, -1, 1], expected: [1, 0, 0] },
    { p: [-1, 1, 1], expected: [0, 1, 0] },
    { p: [2, 2, 1], expected: [1, 1, 0] },
    { p: [0.5, 0.5, 1], expected: [0.5, 0.5, 0] },
  ];
  const answers = cases.map(({ p }) => closestOnTriangle(new THREE.Vector3().fromArray(p), a, b, c, new THREE.Vector3()));
  expect(answers.map(p => p.toArray())).toStrictEqual(cases.map(c => c.expected));
  expect([a.toArray(), b.toArray(), c.toArray()]).toStrictEqual([[0, 0, 0], [2, 0, 0], [0, 2, 0]]);
});
