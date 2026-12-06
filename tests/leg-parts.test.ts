/**
 * A leg article's spines (leg-parts.ts), worked by hand from its stated proportions: a spine stands on
 * the shaft's surface where it is told to, reaches 1.5 shaft radii out and 0.035 of the article's length
 * toward its tip, faces outward on all three sides, and takes the colour of the band it stands on; and
 * a spined bone is the plain bone with every spine added, each on the shaft's own taper.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LEG_SPINES, SPINE, spineGeometry, spinedBone } from "../src/leg-parts.js";
import { boneGeometry } from "../src/util.js";

/** Vertex k of a geometry. */
const vertex = (g: THREE.BufferGeometry, k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(g.getAttribute("position"), k);

describe("spineGeometry", () => {
  test("states its proportions", () => {
    expect(SPINE).toStrictEqual({ out: 1.5, lean: 0.035, halfRound: 0.2, halfAlong: 0.005 });
  });

  test("unturned, is three triangles from a base on the shaft at +x to a tip 1.5 radii out and 0.035 on", () => {
    const g = spineGeometry(2, { along: 0.5, round: 0 });
    expect(g.getAttribute("position").count).toBe(9);
    // base corners at radius 2: two 0.005 back, 0.2 * 2 = 0.4 either side, one 0.005 on; the tip at 2 * 2.5 = 5
    const a = [2, 0.495, -0.4], b = [2, 0.495, 0.4], c = [2, 0.505, 0], tip = [5, 0.535, 0];
    const want = [a, tip, b, b, tip, c, c, tip, a];
    want.forEach(([x, y, z], k) => {
      expect(vertex(g, k).distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(1e-6);
    });
  });

  test("every side faces out of the spike, with a unit normal, at any turn round the shaft", () => {
    for (const round of [0, 0.6, 2.1, 3.5, 4.2]) {
      const g = spineGeometry(1, { along: 0.42, round }), normal = g.getAttribute("normal");
      const middle = new THREE.Vector3();
      for (let k = 0; k < 9; k++) middle.addScaledVector(vertex(g, k), 1 / 9);
      for (let f = 0; f < 3; f++) {
        const face = vertex(g, f * 3).add(vertex(g, f * 3 + 1)).add(vertex(g, f * 3 + 2)).divideScalar(3);
        const n = new THREE.Vector3().fromBufferAttribute(normal, f * 3);
        expect(n.length()).toBeCloseTo(1, 6);
        expect(n.dot(face.sub(middle))).toBeGreaterThan(0);
      }
    }
  });

  test("turned, its tip stands 2.5 radii from the axis at that angle about +y", () => {
    const round = 2.1, g = spineGeometry(0.9, { along: 0.93, round }), tip = vertex(g, 1);
    // three's rotateY turns +x toward -z
    expect(tip.x).toBeCloseTo(2.25 * Math.cos(round), 6);
    expect(tip.z).toBeCloseTo(-2.25 * Math.sin(round), 6);
    expect(tip.y).toBeCloseTo(0.965, 6);
  });

  test("carries the shaft's texture coordinate at its height on every vertex", () => {
    const uv = spineGeometry(1, { along: 0.68, round: 3.5 }).getAttribute("uv");
    expect(uv.count).toBe(9);
    for (let k = 0; k < 9; k++) {
      expect(uv.getX(k)).toBe(0.5);
      expect(uv.getY(k)).toBeCloseTo(0.68, 6);
    }
  });
});

describe("spinedBone", () => {
  test("a leg's spines are two along the article and three round its far end", () => {
    expect(LEG_SPINES.map(s => s.along)).toStrictEqual([0.42, 0.68, 0.93, 0.93, 0.93]);
    expect(LEG_SPINES.map(s => s.round)).toStrictEqual([0.6, 3.5, 0, 2.1, 4.2]);
  });

  test("is the plain bone followed by each spine, standing on the shaft's taper at its height", () => {
    const plain = boneGeometry(1, 0.82, 8), index = plain.index;
    if (index === null) throw new Error("LEG_PARTS_BONE_UNINDEXED");
    const g = spinedBone(1, 0.82, 8, LEG_SPINES);
    expect(g.getAttribute("position").count).toBe(index.count + 9 * LEG_SPINES.length);
    // the bone's own triangles, unmoved
    for (const k of [0, 17, index.count - 1]) {
      const want = new THREE.Vector3().fromBufferAttribute(plain.getAttribute("position"), index.getX(k));
      expect(vertex(g, k).distanceTo(want)).toBeLessThan(1e-6);
    }
    LEG_SPINES.forEach((s, j) => {
      // the shaft's radius there, 1 at the base to 0.82 at the tip; the spine's tip 2.5 of it from the axis
      const r = 1 - 0.18 * s.along, tip = vertex(g, index.count + 9 * j + 1);
      expect(Math.hypot(tip.x, tip.z)).toBeCloseTo(2.5 * r, 5);
      expect(tip.y).toBeCloseTo(s.along + 0.035, 6);
      expect(Math.atan2(-tip.z, tip.x)).toBeCloseTo(Math.atan2(Math.sin(s.round), Math.cos(s.round)), 5);
    });
  });

  test("with no spines is the plain bone alone", () => {
    const index = boneGeometry(1, 0.75, 8).index;
    if (index === null) throw new Error("LEG_PARTS_BONE_UNINDEXED");
    expect(spinedBone(1, 0.75, 8, []).getAttribute("position").count).toBe(index.count);
  });
});
