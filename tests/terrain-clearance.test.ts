/** Continuous soil bounds checked against dense witnesses and an independent first-derivative bound. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { TERRAIN_BEND, terrainClears, terrainHeight } from "../src/terrain.js";
import { seededRandom } from "../src/world/random.js";
import { SOIL_BEND, SOIL_SLOPE } from "./terrain-hand.js";

test("vertical and zero-length intervals accept exact equality and reject a lower base or endpoint", () => {
  const gap = 0.0175, p = new THREE.Vector3(1, terrainHeight(1, 1) + gap, 1);
  expect(terrainClears(p, new THREE.Vector3(0, 1, 0), 1, gap)).toBe(true);
  expect(terrainClears(p, new THREE.Vector3(1, 0, 0), 0, gap)).toBe(true);
  expect(terrainClears(p.clone().add(new THREE.Vector3(0, -1e-9, 0)), new THREE.Vector3(0, 1, 0), 1, gap)).toBe(false);
  expect(terrainClears(p, new THREE.Vector3(0, -1, 0), 1e-9, gap)).toBe(false);
});

test("generated spans reject an actual interior witness and accept an independently bounded height", () => {
  const next = seededRandom(26032), samples = 256, gap = 0.01;
  for (let i = 0; i < 160; i++) {
    const x = next() * 200 - 100, z = next() * 200 - 100, angle = next() * Math.PI * 2, len = 0.05 + next() * 5;
    const d = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    let highest = -Infinity;
    for (let s = 0; s <= samples; s++) highest = Math.max(highest, terrainHeight(x + d.x * len * s / samples, z + d.z * len * s / samples));
    // The maximum's sampled witness is sufficient to refute clearance at this lower height.
    expect(terrainClears(new THREE.Vector3(x, highest + gap - 1e-5, z), d, len, gap)).toBe(false);
    // The first-derivative bound covers every point between the dense witnesses. Add the
    // independent whole-span curvature allowance so this sufficient certificate must succeed.
    const height = highest + gap + SOIL_SLOPE * len / samples + SOIL_BEND * len * len / 8;
    expect(terrainClears(new THREE.Vector3(x, height, z), d, len, gap)).toBe(true);
  }
});

test("slanted spans apply the exact per-step curvature allowance along rising and falling segments", () => {
  const gap = 0.02;
  for (const [d, len] of [
    [new THREE.Vector3(0.6, 0.5, 0.8), 4],
    [new THREE.Vector3(0.8, -0.4, 0.6), 24],
    [new THREE.Vector3(0, 0, 1), 18],
  ] as const) {
    const x = 1.5, z = -2.25;
    const step = len / 12;
    const sag = TERRAIN_BEND * (d.x * d.x + d.z * d.z) * step * step / 8;
    // The tightest base height that clears all 12 sub-intervals is max_i(soil(t_i) - d.y * t_i) + gap + sag.
    let base = -Infinity;
    for (let i = 0; i <= 12; i++) {
      const t = len * i / 12;
      base = Math.max(base, terrainHeight(x + d.x * t, z + d.z * t) - d.y * t);
    }
    expect(terrainClears(new THREE.Vector3(x, base + gap + sag * 1.01, z), d, len, gap)).toBe(true);
    expect(terrainClears(new THREE.Vector3(x, base + gap + sag * 0.99, z), d, len, gap)).toBe(false);
  }
});
