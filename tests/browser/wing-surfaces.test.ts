/** Rendered wing faces, checked against the diagnostic features cited in butterfly-patterns.md. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { context2d } from "../../src/canvas.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { buildButterfly, wingCanvas } from "../../src/wings.js";
import { held } from "../../src/util.js";

/** Resolve a named specimen; an absent catalog entry is an error in the test fixture. */
function species(id: SpeciesId): Species {
  const found = SPECIES.find(sp => sp.id === id);
  if (!found) throw new Error(`SPECIMEN_ABSENT: ${id}`);
  return found;
}

/** Count blue pixels on each half of the real model, seen from above or below. */
function bluePixels(view: number): readonly number[] {
  const renderer = new THREE.WebGLRenderer();
  renderer.setSize(256, 256);
  const target = new THREE.WebGLRenderTarget(256, 256);
  const scene = new THREE.Scene();
  scene.add(buildButterfly(species(SpeciesId.Morpho)).root);
  scene.add(new THREE.AmbientLight(0xffffff, 3));
  const camera = new THREE.OrthographicCamera(-0.65, 0.65, 0.65, -0.65, 0.01, 10);
  camera.position.set(0, view * 2, 0);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 0);
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const pixels = new Uint8Array(256 * 256 * 4);
  renderer.readRenderTargetPixels(target, 0, 0, 256, 256, pixels);
  const count = [0, 0];
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4;
    const r = held(pixels[i], i, pixels.length), g = held(pixels[i + 1], i + 1, pixels.length);
    const b = held(pixels[i + 2], i + 2, pixels.length);
    if (b > r * 1.4 && b > g * 1.1 && b > 50) {
      const half = x < 128 ? 0 : 1;
      count[half] = held(count[half], half, count.length) + 1;
    }
  }
  target.dispose(); renderer.dispose();
  return count;
}

test("both mirrored morpho wings are blue above and brown rather than blue below", () => {
  // UF/IFAS IN1101, adult description and dorsal/ventral photographs. Thresholds distinguish
  // large blue fields from small eyespot centers; they are not calibrated pigment measurements.
  for (const count of bluePixels(1)) expect(count).toBeGreaterThan(1000);
  for (const count of bluePixels(-1)) expect(count).toBeLessThan(300);
});

test("the buckeye forewing has two separated eyespots", () => {
  // Alabama Butterfly Atlas plate, dorsal forewing: small apical and large pale-band eyespots.
  const canvas = wingCanvas(species(SpeciesId.Buckeye));
  const pixels = context2d(canvas).getImageData(0, 0, canvas.width, Math.floor(canvas.height * 0.46));
  const visited = new Set<number>();
  let regions = 0;
  const violet = (p: number): boolean => {
    const i = p * 4;
    const r = held(pixels.data[i], i, pixels.data.length), g = held(pixels.data[i + 1], i + 1, pixels.data.length);
    const b = held(pixels.data[i + 2], i + 2, pixels.data.length);
    // Upheld claim 56c979a9: exact RGB fragments the small eye's antialiased violet annulus.
    return b > r * 1.2 && b > g * 1.3;
  };
  for (let p = 0; p < pixels.width * pixels.height; p++) {
    if (visited.has(p) || !violet(p)) continue;
    const pending = [p]; let area = 0;
    while (pending.length) {
      const q = pending.pop();
      if (q === undefined) throw new Error("EMPTY_COMPONENT: a nonempty queue lost its point");
      if (visited.has(q) || !violet(q)) continue;
      visited.add(q); area++;
      for (const n of [q - 1, q + 1, q - pixels.width, q + pixels.width]) {
        if (n >= 0 && n < pixels.width * pixels.height) pending.push(n);
      }
    }
    if (area > 4) regions++;
  }
  expect(regions).toBe(2);
});
