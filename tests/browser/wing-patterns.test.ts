/** Species landmarks and unchanged geometry, read from the materials the real models draw. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { context2d } from "../../src/canvas.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { held } from "../../src/util.js";
import { buildButterfly, wingCanvas } from "../../src/wings.js";

/** A named model's catalog entry. */
function species(id: SpeciesId): Species {
  const sp = SPECIES.find(s => s.id === id);
  if (!sp) throw new Error(`SPECIMEN_ABSENT: ${id}`);
  return sp;
}

/** Read the actual texture bound to a wing mesh; do not repaint it for the test. */
function pixels(mesh: THREE.Object3D): ImageData {
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error("WING_MATERIAL_ABSENT: expected a standard wing mesh");
  }
  const image: unknown = mesh.material.map?.image;
  if (!(image instanceof HTMLCanvasElement)) throw new Error("WING_CANVAS_ABSENT: expected the bound painted texture");
  return context2d(image).getImageData(0, 0, image.width, image.height);
}

/** Fraction of opaque pixels matching a perceptual feature. */
function fraction(data: ImageData, matches: (r: number, g: number, b: number) => boolean): number {
  let total = 0, matching = 0;
  for (let i = 0; i < data.data.length; i += 4) {
    if (held(data.data[i + 3], i + 3, data.data.length) < 250) continue;
    total++;
    if (matches(held(data.data[i], i, data.data.length), held(data.data[i + 1], i + 1, data.data.length),
      held(data.data[i + 2], i + 2, data.data.length))) matching++;
  }
  expect(total).toBeGreaterThan(1000);
  return matching / total;
}

test("every species has distinct upper and lower markings on the same silhouette and keeps its scale", () => {
  // Existing game size factors, explicitly preserved by the operator on 2026-11-29.
  const scales = [1, 0.82, 0.95, 0.95, 1.25, 0.85, 1.05, 1.35, 0.85, 1, 1.1, 1.05, 1.5];
  for (const [index, sp] of SPECIES.entries()) {
    const model = buildButterfly(sp);
    expect(model.root.scale.toArray()).toStrictEqual(Array(3).fill(1.9 * held(scales[index], index, scales.length)));
    for (const hinge of model.hinges) {
      expect(hinge.children).toHaveLength(2);
      const upper = pixels(held(hinge.children[0], 0, hinge.children.length));
      const lower = pixels(held(hinge.children[1], 1, hinge.children.length));
      expect([lower.width, lower.height]).toStrictEqual([upper.width, upper.height]);
      let different = 0;
      for (let i = 0; i < upper.data.length; i += 4) {
        expect(lower.data[i + 3]).toBe(upper.data[i + 3]);
        if (upper.data[i] !== lower.data[i] || upper.data[i + 1] !== lower.data[i + 1] || upper.data[i + 2] !== lower.data[i + 2]) different++;
      }
      expect(different).toBeGreaterThan(1000);
    }
  }
});

test("Gulf undersides carry large pale silver fields and birdwing undersides lose the large green fields", () => {
  const surfaces = (id: SpeciesId): readonly ImageData[] => {
    const hinge = held(buildButterfly(species(id)).hinges[0], 0, 2);
    expect(hinge.children).toHaveLength(2);
    return hinge.children.map(pixels);
  };
  const gulf = surfaces(SpeciesId.Gulf), birdwing = surfaces(SpeciesId.Birdwing);
  const pale = (r: number, g: number, b: number): boolean => Math.min(r, g, b) > 200;
  const green = (r: number, g: number, b: number): boolean => g > r * 1.5 && g > b * 1.3;
  // Florida Museum: conspicuous silver ventral patches. Wilts et al.: large green dorsal fields
  // versus mainly dark-brown ventral wings with only small colored marks.
  expect(fraction(held(gulf[1], 1, 2), pale)).toBeGreaterThan(0.05);
  expect(fraction(held(gulf[1], 1, 2), pale)).toBeGreaterThan(fraction(held(gulf[0], 0, 2), pale) * 2);
  expect(fraction(held(birdwing[0], 0, 2), green)).toBeGreaterThan(0.15);
  expect(fraction(held(birdwing[1], 1, 2), green)).toBeLessThan(0.05);
});

test("mourning cloak blue spots sit inward of the wing edge", () => {
  const canvas = wingCanvas(species(SpeciesId.Cloak));
  const data = context2d(canvas).getImageData(0, 0, canvas.width, canvas.height);
  let blue = 0;
  for (let y = 3; y < data.height - 3; y++) for (let x = 3; x < data.width - 3; x++) {
    const i = (y * data.width + x) * 4;
    const r = held(data.data[i], i, data.data.length), g = held(data.data[i + 1], i + 1, data.data.length);
    const b = held(data.data[i + 2], i + 2, data.data.length);
    if (b <= r * 1.4 || b <= g * 1.2) continue;
    blue++;
    // Missouri's description places the blue row inside the pale outer band. Even a small
    // three-pixel neighborhood must be wing, unlike the former clipped outline stroke.
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]] as const) {
      expect(data.data[((y + dy) * data.width + x + dx) * 4 + 3]).toBeGreaterThan(240);
    }
  }
  expect(blue).toBeGreaterThan(100);
});
