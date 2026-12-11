/**
 * Real-browser unit and integration tests for FootprintTrail (src/footprints.ts): surface-normal
 * orientation (including collinear normal/forward fallbacks), fixed ring-buffer wraparound, world
 * shift, clear, dispose, and live Gait.onStep stamping in Game.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { FOOTPRINT_LIFETIME, FootprintTrail, MAX_FOOTPRINTS } from "../../src/footprints.js";
import { held } from "../../src/util.js";
import { disposeGames, makeGame } from "./page.js";

describe("FootprintTrail", () => {
  test("stamps oriented prints into a fixed ring buffer, handles collinear normals, shifts, clears, and disposes", () => {
    const scene = new THREE.Scene();
    const trail = new FootprintTrail(scene);
    expect(trail.mesh.name).toBe("footprints");
    expect(FOOTPRINT_LIFETIME).toBeGreaterThan(2);

    // Ordinary horizontal soil step
    trail.stamp(new THREE.Vector3(1, 0, 2), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 1.5);
    expect(trail.stamped).toBe(1);
    expect(held(trail.births[0], 0, trail.births.length)).toBeCloseTo(1.5, 5);

    // Collinear forward === normal with |n.x| < 0.9 (vertical up normal)
    trail.stamp(new THREE.Vector3(2, 0, 3), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0), 1.7);
    // Collinear forward === normal with |n.x| >= 0.9 (vertical bark face along +X)
    trail.stamp(new THREE.Vector3(3, 4, 5), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), 1.9);
    expect(trail.stamped).toBe(3);

    // Wrap the fixed ring buffer past MAX_FOOTPRINTS so slot 0 is reused cleanly.
    for (let k = 0; k < MAX_FOOTPRINTS; k++) {
      trail.stamp(new THREE.Vector3(k, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 2 + k * 0.01);
    }
    expect(trail.stamped).toBe(MAX_FOOTPRINTS + 3);
    expect(held(trail.births[0], 0, trail.births.length)).toBeGreaterThan(2);

    // Shift carries every matrix translation cleanly.
    const x0 = held(trail.mesh.instanceMatrix.array[12], 12, trail.mesh.instanceMatrix.array.length);
    const z0 = held(trail.mesh.instanceMatrix.array[14], 14, trail.mesh.instanceMatrix.array.length);
    trail.shift(-25, 40);
    expect(held(trail.mesh.instanceMatrix.array[12], 12, trail.mesh.instanceMatrix.array.length)).toBeCloseTo(x0 - 25, 4);
    expect(held(trail.mesh.instanceMatrix.array[14], 14, trail.mesh.instanceMatrix.array.length)).toBeCloseTo(z0 + 40, 4);

    // Update advances shader clock; clear expires every slot; dispose removes mesh from scene.
    trail.update(10);
    trail.clear();
    expect(held(trail.births[0], 0, trail.births.length)).toBe(-999);
    trail.dispose();
    expect(scene.getObjectByName("footprints")).toBeUndefined();
  });

  test("walking in Game stamps blue footprints on leg touchdowns and Home reset clears them", async () => {
    const g = makeGame();
    g.stick.updatePosition(0, -1);
    for (let f = 0; f < 45; f++) g.tick(1 / 60);
    expect(g.footprints.stamped).toBeGreaterThan(10);
    expect(g.mossGuide.mesh.visible).toBe(true);
    expect(g.mossGuide.builds).toBe(1);
    g.resetToSpawn();
    expect(held(g.footprints.births[0], 0, g.footprints.births.length)).toBe(-999);
    await disposeGames();
  });
});
