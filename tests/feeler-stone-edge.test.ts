/** Continuous stone clearance: a real plateau corner lies between the former thirteen samples. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { turnClear } from "../src/feelers.js";
import { StoneField, stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { setBone } from "../src/util.js";
import { plateau, R, SIDE } from "./cast-fixtures.js";

test("a supplied top grid's closed far side cannot be omitted by the field's peak shortcut", () => {
  // Deliberately remove the generated shape's empty padding through its public height-grid input.
  // Clearance must honor that supplied surface rather than silently assuming an empty last cell.
  const original = stoneShape(plateau, R), top = new Float32Array(original.top.length).fill(0.5);
  const field = new StoneField(), soil = terrainHeight(0, 0);
  const s = field.add({ ...original, top, peak: 0.5 }, 0, soil, 0);
  const gap = 1 / 128, xHi = s.tox + (s.nT - 0.5) * 0.02, zHi = s.toz + (s.nT - 0.5) * 0.02;
  for (const p of [new THREE.Vector3(xHi + gap, soil + 0.3, 0), new THREE.Vector3(0, soil + 0.3, zHi + gap)]) {
    expect(field.peakNear(p.x, p.z, gap)).toBe(-Infinity);
    expect(field.clears(p, new THREE.Vector3(0, 1, 0), 0, gap)).toBe(false);
    expect(field.clears(p, new THREE.Vector3(0, 1, 0), 0.1, gap)).toBe(false);
  }
});

test("a stone corner between clearance samples cannot intersect the exported article", () => {
  const shape = stoneShape(plateau, R), len = 0.13, radius = 0.01, gap = radius + 0.004;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
  const matrix = new THREE.Matrix4();
  // Cell centres are -.05-R+(i+.5)*.02. The last filled centre is at or below SIDE;
  // sample's partial cell extends its flat height to the next centre. This fixes its upper corner
  // from the plateau's input dimensions, independently of a clearance query's returned result.
  const last = Math.floor((SIDE + R + 0.05) / 0.02 - 0.5);
  const edge = -R - 0.05 + (last + 1.5) * 0.02;
  for (let i = 0; i < 25; i++) {
    const x = ((i % 5) - 2) * 23, z = (Math.floor(i / 5) - 2) * 17;
    const ground = new StoneField(), soil = terrainHeight(x, z);
    ground.add(shape, x, soil, z);
    const corner = new THREE.Vector3(x + edge - 0.0002, soil + 0.1, z + edge - 0.0002);
    const dir = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
    const base = corner.clone().addScaledVector(dir, -len * 26 / 32);
    // The tiny diagonal crossing occurs at26/32, between9/12 and10/12. Demonstrate the old
    // certification premise and a material tube intersection through the real field first.
    for (let s = 0; s <= 12; s++) {
      const q = base.clone().addScaledVector(dir, len * s / 12);
      expect(q.y - ground.surface(q.x, q.z)).toBeGreaterThan(gap);
    }
    expect(corner.y - ground.surface(corner.x, corner.z) - radius).toBeLessThan(-0.04);
    expect(turnClear(ground, [], base, dir, len, gap)).toBe(true);
    setBone(mesh, 0, base, base.clone().addScaledVector(dir, len), radius);
    mesh.getMatrixAt(0, matrix);
    const a = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix);
    const b = new THREE.Vector3(0, 1, 0).applyMatrix4(matrix);
    expect(a.distanceTo(b)).toBeCloseTo(len, 5);
    for (let s = 0; s <= 512; s++) {
      const q = a.clone().lerp(b, s / 512);
      expect(q.y - ground.surface(q.x, q.z)).toBeGreaterThanOrEqual(radius);
    }
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});
