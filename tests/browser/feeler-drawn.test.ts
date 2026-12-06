/**
 * How a game's feelers are drawn, against the build they replace: every article at 7d94371's length
 * and thickness, each pair socketed where 7d94371 socketed it (reference-feelers.ts, 7d94371's own
 * code), read from the instance matrices the scene draws.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, BUG_SCALE, ULTIMATE_ARTICLES } from "../../src/dimensions.js";
import { buildModel } from "../../src/model.js";
import { poseMatrix } from "../../src/trail.js";
import { held } from "../../src/util.js";
import { drawn } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";
import { referenceAntennae, referenceUltimate } from "./reference-feelers.js";

/** The thickness an instance matrix draws an article at: its x column's length. */
function thickness(mesh: THREE.InstancedMesh, idx: number): number {
  const e = mesh.instanceMatrix.array, o = 16 * idx;
  return Math.hypot(held(e[o], o, e.length), held(e[o + 1], o + 1, e.length), held(e[o + 2], o + 2, e.length));
}

describe("the feelers", () => {
  test("are drawn at 7d94371's article lengths and thicknesses, socketed where its were", () => {
    const g = makeGame(), ref = buildModel(new THREE.Scene()), headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
    g.bug.update(0);
    poseMatrix(g.bug.headPose, headMat, headQuat);
    referenceAntennae({ mesh: ref.antennae, body: g.bug.body, headPose: g.bug.headPose, headMat, headQuat, t: 0, v: 1,
      points: Array.from({ length: 20 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] });
    referenceUltimate(ref.ultimate, g.bug.body, 0);
    const pairs = [
      { mesh: sceneObject(g, "antennae", THREE.InstancedMesh), refMesh: ref.antennae, n: ANTENNA_ARTICLES, length: (k: number): number => 0.13 * BUG_SCALE * Math.pow(0.985, k) },
      { mesh: sceneObject(g, "ultimate", THREE.InstancedMesh), refMesh: ref.ultimate, n: ULTIMATE_ARTICLES, length: (k: number): number => 0.155 * BUG_SCALE * Math.pow(0.99, k) },
    ];
    for (const { mesh, refMesh, n, length } of pairs) {
      // each side's first article starts at 7d94371's socket, left and right apart
      for (const first of [0, n]) expect(drawn(mesh, first).start.distanceTo(drawn(refMesh, first).start)).toBeLessThan(1e-5);
      expect(drawn(mesh, 0).start.distanceTo(drawn(mesh, n).start)).toBeGreaterThan(0.1);
      for (let i = 0; i < 2 * n; i++) {
        expect(thickness(mesh, i)).toBeCloseTo(thickness(refMesh, i), 6);
        const a = drawn(mesh, i);
        expect(a.end.distanceTo(a.start)).toBeCloseTo(length(i % n), 5);
      }
    }
  });
});
