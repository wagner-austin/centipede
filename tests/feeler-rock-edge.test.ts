/** Rock ledges must clear the article's width, including the Float32 pose actually rendered. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { antennaLength, antennaRadius, CLEAR_MARGIN, turnClear } from "../src/feelers.js";
import { type Obstacle } from "../src/rocks.js";
import { StoneField } from "../src/stones.js";
import { setBone } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

test("the recorded frame81 base beside a higher rock ring cannot certify a clear tube", () => {
  // Exact peak-dip inputs: fleet34750bc2 at006d980, Lavender's
  // centipede-lavender-1796084886.log, frame81/article30/sample0.
  // The centre is 1.25e-7 outside ring21, but its radius is .00422: it overlaps the ledge.
  const rock: Obstacle = {
    kind: "rock", x: 4.405088583007455, y: 0.05908232454289067, z: 2.4958929570857435,
    r: 0.9629275549508386,
    env: new Float32Array([
      0.4229995012283325, 0.4229995012283325, 0.4229995012283325, 0.4229995012283325, 0.4229995012283325,
      0.4215608835220337, 0.4215608835220337, 0.4215608835220337, 0.4215608835220337,
      0.4059504568576813, 0.4059504568576813, 0.4059504568576813,
      0.3773486614227295, 0.3773486614227295, 0.3773486614227295,
      0.3343108296394348, 0.3343108296394348, 0.3343108296394348,
      0.2621035873889923, 0.2621035873889923, 0.2621035873889923,
      0.1789342314004898, 0.1789342314004898, 0.08736786246299744,
    ]),
  };
  const base = new THREE.Vector3(5.051046125630837, 0.24640601353611563, 3.0368634845527596);
  const dir = new THREE.Vector3(0.774239996659497, -0.002059160102137474, 0.6328887638695885);
  expect(Math.hypot(base.x - rock.x, base.z - rock.z) - rock.r * 21 / 24).toBeLessThan(antennaRadius(30));
  expect(() => turnClear(new StoneField(), [rock], base, dir, antennaLength(30), antennaRadius(30) + CLEAR_MARGIN))
    .toThrow(/FEELER_BASE_NOT_CLEAR/);
});

test("generated side corrections keep the exported tube clear after translations and rotations", () => {
  const rng = seededRandom(347), ground = new StoneField();
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 1);
  const matrix = new THREE.Matrix4();
  let corrected = 0;
  for (let i = 0; i < 160; i++) {
    const angle = rng() * 2 * Math.PI, r = 0.3 + rng(), radius = 0.003 + 0.01 * rng();
    const x = 2000 * rng() - 1000, z = 2000 * rng() - 1000;
    // Both ground and rock top are far below/above this horizontal article respectively.
    // Its centre would miss the cylinder by half its radius; its tube would intersect it.
    const rock: Obstacle = { kind: "rock", x, z, y: 10, r, env: new Float32Array([1]) };
    const normal = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const tangent = new THREE.Vector3(-normal.z, 0, normal.x);
    const base = new THREE.Vector3(x, 10.5, z).addScaledVector(normal, r + radius / 2).addScaledVector(tangent, -0.3);
    const dir = tangent.clone(), len = 0.6;
    if (turnClear(ground, [rock], base, dir, len, radius + CLEAR_MARGIN)) corrected++;
    setBone(mesh, 0, base, base.clone().addScaledVector(dir, len), radius);
    mesh.getMatrixAt(0, matrix);
    const a = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix);
    const b = new THREE.Vector3(0, 1, 0).applyMatrix4(matrix);
    const delta = b.clone().sub(a);
    const t = Math.max(0, Math.min(1, -((a.x - x) * delta.x + (a.z - z) * delta.z) / (delta.x ** 2 + delta.z ** 2)));
    const closest = a.clone().addScaledVector(delta, t);
    // Independent cylinder distance, evaluated on the matrix read from the real instance buffer.
    expect(Math.hypot(closest.x - x, closest.z - z) - r).toBeGreaterThanOrEqual(radius);
    expect(a.y).toBeLessThan(11 - radius);
    expect(b.y).toBeLessThan(11 - radius);
  }
  expect(corrected).toBe(160);
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
});
