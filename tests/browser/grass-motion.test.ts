/** Real GPU grass frames: millimetre-scale foot movement cannot flip a blade across its root. */
import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { grassMaterial } from "../../src/flora.js";
import { ROUTES } from "../../src/routes.js";
import { CYCLE_SECONDS } from "../../src/sky-cycle.js";
import { held } from "../../src/util.js";
import { SKY } from "../../src/world.js";
import { makeGame } from "./page.js";

const disposables: { dispose(): void }[] = [];
afterEach(() => {
  for (const resource of disposables) resource.dispose();
  disposables.length = 0;
});

// At z=0.063m the contact core's -z force (0.063/(0.6*0.35)=0.3)
// cancels the blade's natural lean. That cancellation must be smooth too.
test.each([0, 17, -31].flatMap(origin => [1, 2].flatMap(contacts => [0, 0.063].map(z => ({ origin, contacts, z })))))("$contacts contacts crossing a blade at x=$origin z=$z bend continuously", ({ origin, contacts, z }) => {
  const grass = grassMaterial();
  const renderer = new THREE.WebGLRenderer();
  const target = new THREE.WebGLRenderTarget(512, 512);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 10);
  camera.position.set(origin, 0.5, 3);
  camera.lookAt(origin, 0.5, 0);
  const mesh = new THREE.InstancedMesh(grass.geometry, grass.material, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0.15, 1, 1));
  mesh.position.x = origin;
  scene.add(mesh);
  disposables.push(mesh, grass.geometry, grass.material, target, renderer);
  renderer.setRenderTarget(target);
  const pixels = new Uint8Array(512 * 512 * 4);
  const centroid = (): number => {
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, 512, 512, pixels);
    let sum = 0, count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (held(pixels[i], i, pixels.length) > 20) { sum += (i / 4) % 512; count++; }
    }
    expect(count).toBeGreaterThan(100);
    return sum / count;
  };
  grass.pressed(0);
  const rest = centroid();
  held(grass.pressers[1], 1, grass.pressers.length).set(origin + 0.3, 0, 0, 0.6);
  grass.pressed(contacts);
  const positions: number[] = [];
  for (let step = -10; step <= 10; step++) {
    held(grass.pressers[0], 0, grass.pressers.length).set(origin + step * 0.001, 0, z, 0.6);
    positions.push(centroid());
  }
  // A 1 mm step is 0.17 pixels at this projection. Allow 3 pixels for bend
  // magnification and raster edges, but never the old cross-root jump.
  for (let i = 1; i < positions.length; i++) {
    expect(Math.abs(held(positions[i], i, positions.length) - held(positions[i - 1], i - 1, positions.length))).toBeLessThan(3);
  }
  grass.pressed(1);
  held(grass.pressers[0], 0, grass.pressers.length).set(origin - 0.3, 0, 0, 0.6);
  expect(centroid() - rest).toBeGreaterThan(10);
  held(grass.pressers[0], 0, grass.pressers.length).set(origin + 0.3, 0, 0, 0.6);
  expect(rest - centroid()).toBeGreaterThan(10);
  held(grass.pressers[0], 0, grass.pressers.length).set(origin, 2, 0, 0.6);
  expect(centroid()).toBeCloseTo(rest, 6);
  grass.pressed(0);
  expect(centroid()).toBeCloseTo(rest, 6);
});

test("the game renders without scene fog and cycles from golden-violet dusk to starlit moonlit night", () => {
  const open = ROUTES.get("open");
  if (open === undefined) throw new Error("OPEN_ROUTE_MISSING");
  const game = makeGame(undefined, open);
  expect(game.scene.fog).toBeNull();

  const side = 64;
  game.renderer.setPixelRatio(1);
  game.renderer.setSize(side, side, false);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  cam.position.set(open.x, 40, open.z);
  const sampleSkyAt = (dir: THREE.Vector3, t: number): readonly [number, number, number] => {
    cam.lookAt(cam.position.clone().add(dir));
    cam.updateMatrixWorld();
    game.world.place(cam, cam.position, t);
    game.renderer.render(game.scene, cam);
    const gl = game.renderer.getContext(), px = new Uint8Array(4);
    gl.readPixels(side / 2, side / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];
  };

  // Phase 0 (dusk): twilight blue zenith, warm sunset horizon band on the sun side, warm low setting sun
  const [dzr, dzg, dzb] = sampleSkyAt(new THREE.Vector3(0, 1, 0), 0);
  const sunsetHorDir = new THREE.Vector3(SKY.sunDirection.x, 0.04, SKY.sunDirection.z).normalize();
  const [dhr, dhg, dhb] = sampleSkyAt(sunsetHorDir, 0);
  const [dsr, dsg, dsb] = sampleSkyAt(SKY.sunDirection, 0);
  expect(dzb).toBeGreaterThan(dzr + 30);
  expect(dzb).toBeLessThan(205);
  expect(dhr).toBeGreaterThan(dhb + 35);
  expect(dsr).toBeGreaterThan(200);
  expect(dsr + dsg + dsb).toBeGreaterThan(dzr + dzg + dzb + 160);

  // Phase 0.5 (starlit night): deep midnight zenith, cool darker horizon, bright silver moon, and twinkling stars
  const half = CYCLE_SECONDS / 2;
  const [nzr, nzg, nzb] = sampleSkyAt(new THREE.Vector3(0, 1, 0), half);
  const [nhr, nhg, nhb] = sampleSkyAt(new THREE.Vector3(0, 0.02, -1).normalize(), half);
  const [nmr, nmg, nmb] = sampleSkyAt(SKY.moonDirection, half);
  expect(nzr + nzg + nzb).toBeLessThan(dzr + dzg + dzb - 80);
  expect(nhr + nhg + nhb).toBeLessThan(dhr + dhg + dhb - 150);
  expect(nmb).toBeGreaterThan(170);
  expect(nmr + nmg + nmb).toBeGreaterThan(nzr + nzg + nzb + 300);

  // Scan the upper starlit hemisphere for distinct twinkling star pixels brighter than the midnight sky
  cam.lookAt(cam.position.clone().add(new THREE.Vector3(0.25, 0.85, 0.45).normalize()));
  cam.updateMatrixWorld();
  game.world.place(cam, cam.position, half);
  game.renderer.render(game.scene, cam);
  const gl = game.renderer.getContext(), field = new Uint8Array(side * side * 4);
  gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, field);
  let stars = 0;
  for (let i = 0; i < field.length; i += 4) {
    const lum = (field[i] ?? 0) + (field[i + 1] ?? 0) + (field[i + 2] ?? 0);
    if (lum > 240) stars++;
  }
  expect(stars).toBeGreaterThan(0);
  game.dispose();
});
