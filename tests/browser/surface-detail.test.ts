// The ground mesh and the gravel as the real Game builds them (src/ground-mesh.ts, src/gravel-detail.ts).
import * as THREE from "three";
import { expect, test } from "vitest";
import { makeGame } from "./page.js";

test("the delivered ground keeps the 5/6-unit grid within 40 units and covers the whole 260-unit span", () => {
  const game = makeGame();
  const ground = game.scene.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry);
  if (!(ground instanceof THREE.Mesh)) throw new Error("missing soil mesh");
  const position = ground.geometry.getAttribute("position");
  const xs = [...new Set(Array.from({ length: position.count }, (_, i) => position.getX(i)))].sort((a, b) => a - b);
  expect(xs[0]).toBe(-130);
  expect(xs.at(-1)).toBe(130);
  // 40 units either side at 5/6 a unit: 48 steps each way and the centre, 97 lines
  const near = xs.filter(x => Math.abs(x) <= 40);
  expect(near).toHaveLength(97);
  near.forEach((x, i) => expect(x).toBeCloseTo(-40 + i * 5 / 6, 4));
  const index = ground.geometry.index;
  if (index === null) throw new Error("the soil mesh is not indexed");
  // 48 near and 54 far cells each way from the centre, 204 across: 204 x 204 x 2 triangles
  expect(index.count / 3).toBe(83_232);
});

test("a chunk's gravel is twenty-faced, submitted with the camera beside it and not 100 units off, and back on return", () => {
  const game = makeGame();
  const chunk = game.world.chunks.chunks.values().next().value;
  if (chunk === undefined) throw new Error("missing chunk");
  const grit = chunk.group.children.find(o => o instanceof THREE.InstancedMesh && o.geometry instanceof THREE.IcosahedronGeometry);
  if (!(grit instanceof THREE.InstancedMesh)) throw new Error("missing gravel");
  expect(grit.geometry.index).toBeNull();
  expect(grit.geometry.getAttribute("position").count / 3).toBe(20);
  game.scene.updateMatrixWorld(true);
  const origin = new THREE.Vector3();
  grit.getWorldPosition(origin);
  const full = grit.count;
  expect(full).toBeGreaterThan(0);
  // the delivered batch alone in a scene, frustum culling off so only its range culling decides, the
  // triangles the renderer submits counted (renderer.info resets each render), at the chunk's own place
  // and a world width away either way
  const scene = new THREE.Scene(), group = new THREE.Group();
  group.add(grit);
  scene.add(group);
  grit.frustumCulled = false;
  for (const wrap of [0, 2000, -2000]) {
    group.position.copy(origin).add(new THREE.Vector3(wrap, 0, wrap));
    for (const offset of [100, 0, 100, 0]) {
      game.camera.position.copy(group.position).add(new THREE.Vector3(offset, 2, offset));
      game.camera.lookAt(group.position);
      game.renderer.render(scene, game.camera);
      const drawn = offset === 0 ? full : 0;
      expect(grit.count).toBe(drawn);
      expect(game.renderer.info.render.triangles).toBe(drawn * 20);
    }
  }
});
