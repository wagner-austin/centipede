/**
 * Shared wing-marking primitives (src/wing-markings.ts) and wing-assembly invariants (src/wings.ts):
 * painted on real 2D canvases and verified on the built Three.js models.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { context2d, paint } from "../../src/canvas.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { held } from "../../src/util.js";
import { malachitePatches, mottling, tigerBars, zebraBands } from "../../src/wing-markings.js";
import { H, OUTLINES, W, WingSurface } from "../../src/wing-paint.js";
import { buildButterfly, wingCanvas } from "../../src/wings.js";

/** Parse a six-digit hex colour into [r, g, b]. */
function rgb(hex: string): readonly [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

/** Read [r, g, b, a] at integer canvas coordinates (x, y). */
function rgba(data: ImageData, x: number, y: number): readonly [number, number, number, number] {
  const cx = Math.max(0, Math.min(data.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(data.height - 1, Math.round(y)));
  const i = (cy * data.width + cx) * 4;
  return [
    held(data.data[i], i, data.data.length),
    held(data.data[i + 1], i + 1, data.data.length),
    held(data.data[i + 2], i + 2, data.data.length),
    held(data.data[i + 3], i + 3, data.data.length),
  ];
}

/** Whether any painted pixel within radius r of (u, v) matches hex within tol per channel. */
function nearColor(data: ImageData, u: number, v: number, hex: string, r = 2, tol = 12): boolean {
  const [er, eg, eb] = rgb(hex);
  const px = Math.round(u * W), py = Math.round(v * H);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const [cr, cg, cb, ca] = rgba(data, px + dx, py + dy);
    if (ca >= 120 && Math.abs(cr - er) <= tol && Math.abs(cg - eg) <= tol && Math.abs(cb - eb) <= tol) return true;
  }
  return false;
}

/** Count pixels with alpha above 20 inside a (u, v) rectangle. */
function paintedCount(data: ImageData, u0: number, v0: number, u1: number, v1: number): number {
  let count = 0;
  const x0 = Math.max(0, Math.floor(u0 * W)), x1 = Math.min(W - 1, Math.ceil(u1 * W));
  const y0 = Math.max(0, Math.floor(v0 * H)), y1 = Math.min(H - 1, Math.ceil(v1 * H));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (rgba(data, x, y)[3] > 20) count++;
  }
  return count;
}

/** Resolve a species entry from SPECIES. */
function species(id: SpeciesId): Species {
  const found = SPECIES.find(sp => sp.id === id);
  if (!found) throw new Error(`SPECIMEN_ABSENT: ${id}`);
  return found;
}

test("malachitePatches paints full forewing ellipses and hindwing patch plus dots without inheriting prior subpaths", () => {
  const foreLayer = paint(W, H);
  foreLayer.g.beginPath(); foreLayer.g.rect(0, 0, 20, 20);
  malachitePatches(foreLayer.g, true, "#7ee0a0");
  const fore = foreLayer.g.getImageData(0, 0, W, H);
  // Preexisting corner subpath must not be filled; every quadrant of the primary forewing patch must be painted.
  expect(rgba(fore, 10, 10)[3]).toBe(0);
  for (const [u, v] of [[0.3, 0.3], [0.22, 0.25], [0.38, 0.25], [0.22, 0.35], [0.38, 0.35], [0.55, 0.36], [0.86, 0.12]] as const) {
    expect(nearColor(fore, u, v, "#7ee0a0", 1, 4)).toBe(true);
  }
  // Gap between patches stays clear (proving beginPath separated iterations) and hindwing area stays empty.
  expect(rgba(fore, 0.43 * W, 0.22 * H)[3]).toBe(0);
  expect(paintedCount(fore, 0, 0.55, 1, 1)).toBe(0);

  const hindLayer = paint(W, H);
  hindLayer.g.beginPath(); hindLayer.g.rect(0, 0, 20, 20);
  malachitePatches(hindLayer.g, false, "#b6d88c");
  const hind = hindLayer.g.getImageData(0, 0, W, H);
  expect(rgba(hind, 10, 10)[3]).toBe(0);
  for (const [u, v] of [[0.32, 0.62], [0.18, 0.57], [0.46, 0.59], [0.2, 0.68], [0.45, 0.68], [0.66, 0.74], [0.44, 0.9]] as const) {
    expect(nearColor(hind, u, v, "#b6d88c", 1, 4)).toBe(true);
  }
  expect(paintedCount(hind, 0, 0, 1, 0.42)).toBe(0);
});

test("zebraBands separates forewing bands and dots from hindwing bands", () => {
  const foreLayer = paint(W, H);
  zebraBands(foreLayer.g, true, "#f0e070");
  const fore = foreLayer.g.getImageData(0, 0, W, H);
  for (const [u, v] of [[0.55, 0.22], [0.6, 0.34], [0.74, 0.26], [0.82, 0.25]] as const) {
    expect(nearColor(fore, u, v, "#f0e070", 1, 4)).toBe(true);
  }
  expect(paintedCount(fore, 0, 0.5, 1, 1)).toBe(0);

  const hindLayer = paint(W, H);
  zebraBands(hindLayer.g, false, "#e9dfac");
  const hind = hindLayer.g.getImageData(0, 0, W, H);
  for (const [u, v] of [[0.4, 0.5], [0.45, 0.64]] as const) {
    expect(nearColor(hind, u, v, "#e9dfac", 1, 4)).toBe(true);
  }
  expect(paintedCount(hind, 0, 0, 1, 0.4)).toBe(0);
});

test("tigerBars paints four dark slanted forewing bars over any prior fill style", () => {
  const layer = paint(W, H);
  layer.g.fillStyle = "#ff0000";
  tigerBars(layer.g);
  const data = layer.g.getImageData(0, 0, W, H);
  for (const [u0, u1] of [[0.1, 0.16], [0.28, 0.35], [0.48, 0.54], [0.66, 0.7]] as const) {
    expect(nearColor(data, (u0 + u1) / 2, 0.05, "#16120c", 1, 4)).toBe(true);
    // At v = 0.27 the bar has slanted left toward u0 - 0.05 and away from u1 + 0.02.
    expect(nearColor(data, u0 - 0.03, 0.27, "#16120c", 1, 4)).toBe(true);
    expect(rgba(data, (u1 + 0.02) * W, 0.27 * H)[3]).toBe(0);
  }
});

test("mottling draws exactly 47 deterministic broken chevrons at their expected positions and orientations", () => {
  const layer = paint(W, H);
  mottling(layer.g, "#e0d8bc");
  const data = layer.g.getImageData(0, 0, W, H);
  // Check isolated marks 0, 1, 2, 3, and 10 at start, upward peak, and downward tail.
  for (const mark of [0, 1, 2, 3, 10]) {
    const u = 0.02 + ((mark * 37) % 76) / 100;
    const v = 0.44 + ((mark * 29) % 49) / 100;
    const len = 0.015 + (mark % 4) * 0.013;
    expect(nearColor(data, u, v, "#e0d8bc", 1, 8)).toBe(true);
    expect(nearColor(data, u + len, v - 0.012, "#e0d8bc", 1, 8)).toBe(true);
    expect(nearColor(data, u + len * 1.6, v + 0.008, "#e0d8bc", 1, 8)).toBe(true);
  }
  // Mark 3's chevron must not bend downward at the peak or end at length / 1.6; mark 47 must not exist.
  const u3 = 0.02 + ((3 * 37) % 76) / 100, v3 = 0.44 + ((3 * 29) % 49) / 100, len3 = 0.015 + 3 * 0.013;
  expect(rgba(data, (u3 + len3) * W, (v3 + 0.012) * H)[3]).toBe(0);
  expect(rgba(data, (u3 + len3 / 1.6) * W, (v3 + 0.008) * H)[3]).toBe(0);
  expect(rgba(data, (u3 + len3 * 1.6) * W, (v3 - 0.008) * H)[3]).toBe(0);
  expect(rgba(data, 0.69 * W, 0.84 * H)[3]).toBe(0);
});

test("wingCanvas clips to the wing silhouette and paints inset dashed border spots on both wings", () => {
  const monarch = species(SpeciesId.Monarch);
  const data = context2d(wingCanvas(monarch, WingSurface.Upper)).getImageData(0, 0, W, H);
  // Outside the clipped wing outline must remain transparent.
  expect(rgba(data, 2, 2)[3]).toBe(0);
  expect(rgba(data, W - 3, H - 3)[3]).toBe(0);
  // Along the 0.9-inset outer contour of both forewing and hindwing, pale spots alternate with dark margin.
  for (const [isFore, pts] of [[true, OUTLINES.round.fore], [false, OUTLINES.round.hind]] as const) {
    const cx = W * 0.4, cy = H * (isFore ? 0.3 : 0.7);
    const p2 = held(pts[2], 2, pts.length), p3 = held(pts[3], 3, pts.length), p4 = held(pts[4], 4, pts.length);
    let paleSpots = 0, darkGaps = 0;
    for (let step = 1; step < 60; step++) {
      const t = step / 60;
      const u = (1 - t) * (1 - t) * p2[0] + 2 * t * (1 - t) * p3[0] + t * t * p4[0];
      const v = (1 - t) * (1 - t) * p2[1] + 2 * t * (1 - t) * p3[1] + t * t * p4[1];
      const x = cx + 0.9 * (u * W - cx), y = cy + 0.9 * (v * H - cy);
      const [r, g, b] = rgba(data, x, y);
      if (r > 180 && g > 170 && b > 150) paleSpots++;
      else if (r < 45 && g < 35 && b < 30) darkGaps++;
    }
    expect(paleSpots).toBeGreaterThan(4);
    expect(darkGaps).toBeGreaterThan(10);
  }
});

test("buildButterfly caches sRGB wing materials across instances and enables shadow casting on every wing mesh", () => {
  const sp = species(SpeciesId.Swallowtail);
  const first = buildButterfly(sp), second = buildButterfly(sp);
  const h1 = held(first.hinges[0], 0, 2), h2 = held(second.hinges[0], 0, 2);
  for (const idx of [0, 1] as const) {
    const m1 = held(h1.children[idx], idx, 2), m2 = held(h2.children[idx], idx, 2);
    if (!(m1 instanceof THREE.Mesh) || !(m2 instanceof THREE.Mesh)) throw new Error("WING_MESH_ABSENT");
    if (!(m1.material instanceof THREE.MeshStandardMaterial)) throw new Error("WING_MAT_ABSENT");
    expect(m1.material).toBe(m2.material);
    expect(m1.material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(m1.castShadow).toBe(true);
    expect(m2.castShadow).toBe(true);
  }
});
