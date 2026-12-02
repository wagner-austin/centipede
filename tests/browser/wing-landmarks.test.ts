/**
 * Dorsal (src/species.ts) and ventral (src/wing-undersides.ts) species landmarks, sampled from the
 * painted wing canvases and unclipped surface patterns.
 */
import { expect, test } from "vitest";
import { context2d, paint } from "../../src/canvas.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { held } from "../../src/util.js";
import { H, OUTLINES, W, WingSurface } from "../../src/wing-paint.js";
import {
  birdwingLower, cloakLower, monarchLower, sulphurLower, whiteLower,
} from "../../src/wing-undersides.js";
import { wingCanvas } from "../../src/wings.js";

/** Parse a six-digit hex colour into [r, g, b]. */
function rgb(hex: string): readonly [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

/** Read [r, g, b, a] at integer pixel coordinates (x, y). */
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

/** Whether any opaque pixel within radius r of pixel (px, py) matches hex within tol per channel. */
function nearPx(data: ImageData, px: number, py: number, hex: string, r = 2, tol = 10): boolean {
  const [er, eg, eb] = rgb(hex);
  const rx = Math.round(px), ry = Math.round(py);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const [cr, cg, cb, ca] = rgba(data, rx + dx, ry + dy);
    if (ca >= 220 && Math.abs(cr - er) <= tol && Math.abs(cg - eg) <= tol && Math.abs(cb - eb) <= tol) return true;
  }
  return false;
}

/** Whether any opaque pixel within radius r of (u, v) matches hex within tol per channel. */
const near = (data: ImageData, u: number, v: number, hex: string, r = 2, tol = 10): boolean =>
  nearPx(data, u * W, v * H, hex, r, tol);

/** Paint one surface of a species through wingCanvas and read back its pixels. */
function surfaceData(id: SpeciesId, surface: WingSurface): ImageData {
  const sp = SPECIES.find(s => s.id === id);
  if (!sp) throw new Error(`SPECIMEN_ABSENT: ${id}`);
  return context2d(wingCanvas(sp, surface)).getImageData(0, 0, W, H);
}

/** Paint a WingPattern directly on an unclipped canvas for fore/hind isolation checks. */
function unclipped(sp: Species["underside"], fore: boolean): ImageData {
  const layer = paint(W, H);
  sp.paint(layer.g, fore);
  return layer.g.getImageData(0, 0, W, H);
}

/** Whether any pixel within radius r of (u, v) satisfies a colour predicate. */
function anyNear(
  data: ImageData, u: number, v: number, r: number, pred: (cr: number, cg: number, cb: number) => boolean,
): boolean {
  const px = Math.round(u * W), py = Math.round(v * H);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const [cr, cg, cb, ca] = rgba(data, px + dx, py + dy);
    if (ca >= 220 && pred(cr, cg, cb)) return true;
  }
  return false;
}

test("dorsal species patterns paint their diagnostic polygons, bands, margins, and green fields", () => {
  const painted = surfaceData(SpeciesId.Painted, WingSurface.Upper);
  for (const [u, v] of [[0.28, 0.28], [0.44, 0.35], [0.63, 0.4], [0.49, 0.81]] as const) {
    expect(near(painted, u, v, "#1a1210", 2, 8)).toBe(true);
  }
  expect(near(painted, 0.6, 0.21, "#f6efe4", 2, 10)).toBe(true);

  const swallowtail = surfaceData(SpeciesId.Swallowtail, WingSurface.Upper);
  expect(near(swallowtail, 0.49, 0.24, "#16120c", 1, 4)).toBe(true);

  const buckeye = surfaceData(SpeciesId.Buckeye, WingSurface.Upper);
  expect(near(buckeye, 0.66, 0.2, "#ece2cc", 2, 10)).toBe(true);

  const zebra = surfaceData(SpeciesId.Zebra, WingSurface.Upper);
  expect(near(zebra, 0.55, 0.22, "#f0e070", 2, 10)).toBe(true);

  const morpho = surfaceData(SpeciesId.Morpho, WingSurface.Upper);
  expect(near(morpho, 0.7, 0.81, "#0e0c14", 3, 6)).toBe(true);

  const sulphur = surfaceData(SpeciesId.Sulphur, WingSurface.Upper);
  expect(near(sulphur, 0.89, 0.31, "#2a2010", 3, 8)).toBe(true);

  const cloak = surfaceData(SpeciesId.Cloak, WingSurface.Upper);
  expect(near(cloak, 0.72, 0.36, "#587ac7", 2, 10)).toBe(true);
  expect(near(cloak, 0.47, 0.83, "#587ac7", 2, 10)).toBe(true);
  expect(near(cloak, 0.7, 0.81, "#ecd894", 3, 10)).toBe(true);

  const malachite = surfaceData(SpeciesId.Malachite, WingSurface.Upper);
  expect(near(malachite, 0.3, 0.3, "#7ee0a0", 2, 10)).toBe(true);

  const birdwing = surfaceData(SpeciesId.Birdwing, WingSurface.Upper);
  // Three corners of forewing green tooth [0.55, 0.24] plus the broad hindwing green field.
  for (const [u, v] of [[0.55, 0.22], [0.52, 0.3], [0.58, 0.3], [0.35, 0.57]] as const) {
    expect(near(birdwing, u, v, "#28e070", 1, 10)).toBe(true);
  }
});

test("monarch, white, painted, admiral, and swallowtail undersides match their diagnostic markings", () => {
  const monarch = surfaceData(SpeciesId.Monarch, WingSurface.Lower);
  expect(near(monarch, 0.7, 0.81, "#211a13", 3, 6)).toBe(true);
  expect(near(monarch, 0.79, 0.16, "#f6eee1", 2, 10)).toBe(true);
  expect(near(unclipped(monarchLower, false), 0.79, 0.16, "#f6eee1", 1, 15)).toBe(false);
  // Inset cream spots inside Monarch's ventral outer margin.
  let monarchSpots = 0;
  const f = OUTLINES.round.fore, cx = W * 0.4, cy = H * 0.3;
  const f2 = held(f[2], 2, f.length), f3 = held(f[3], 3, f.length), f4 = held(f[4], 4, f.length);
  for (let s = 1; s < 50; s++) {
    const t = s / 50;
    const u = (1 - t) * (1 - t) * f2[0] + 2 * t * (1 - t) * f3[0] + t * t * f4[0];
    const v = (1 - t) * (1 - t) * f2[1] + 2 * t * (1 - t) * f3[1] + t * t * f4[1];
    if (nearPx(monarch, cx + 0.9 * (u * W - cx), cy + 0.9 * (v * H - cy), "#f4efe2", 1, 20)) monarchSpots++;
  }
  expect(monarchSpots).toBeGreaterThan(3);

  const white = surfaceData(SpeciesId.White, WingSurface.Lower);
  expect(near(white, 0.62, 0.32, "#525148", 2, 10)).toBe(true);
  expect(near(unclipped(whiteLower, false), 0.62, 0.32, "#525148", 1, 20)).toBe(false);

  const painted = surfaceData(SpeciesId.Painted, WingSurface.Lower);
  expect(near(painted, 0.78, 0.24, "#433c35", 2, 10)).toBe(true);
  expect(near(painted, 0.79, 0.18, "#f5eddb", 2, 10)).toBe(true);
  expect(anyNear(painted, 0.39, 0.73, 2, (r, g, b) => r > 195 && g > 185 && b > 155)).toBe(true);
  expect(nearPx(painted, 0.46 * W, 0.84 * H, "#839c9d", 1, 10)).toBe(true);
  expect(nearPx(painted, 0.46 * W + 4.5, 0.84 * H, "#594b36", 1, 12)).toBe(true);
  expect(nearPx(painted, 0.46 * W + 7.5, 0.84 * H, "#eee0b7", 1, 12)).toBe(true);
  expect(near(painted, 0.915, 0.29, "#d6c9b0", 3, 10)).toBe(true);

  const admiral = surfaceData(SpeciesId.Admiral, WingSurface.Lower);
  expect(near(admiral, 0.52, 0.26, "#c04e32", 2, 10)).toBe(true);
  expect(near(admiral, 0.72, 0.18, "#e4e0d0", 2, 10)).toBe(true);
  expect(near(admiral, 0.72, 0.34, "#6f8eac", 2, 12)).toBe(true);
  expect(anyNear(admiral, 0.39, 0.73, 2, r => r > 130)).toBe(true);
  expect(near(admiral, 0.7, 0.81, "#453d33", 3, 10)).toBe(true);

  const swallowtail = surfaceData(SpeciesId.Swallowtail, WingSurface.Lower);
  expect(near(swallowtail, 0.49, 0.24, "#16120c", 1, 4)).toBe(true);
  expect(near(swallowtail, 0.28, 0.76, "#302b25", 1, 6)).toBe(true);
  expect(near(swallowtail, 0.34, 0.76, "#df8b40", 2, 10)).toBe(true);
  expect(near(swallowtail, 0.36, 0.7, "#6a91b2", 2, 12)).toBe(true);
  // Thin golden-brown vein (#958353) on yellow forewing ground: darker than ground, never black.
  expect(anyNear(swallowtail, 0.51, 0.3675, 2, r => r <= 190)).toBe(true);
  expect(anyNear(swallowtail, 0.51, 0.3675, 2, r => r < 110)).toBe(false);
  expect(near(swallowtail, 0.88, 0.27, "#332e24", 3, 10)).toBe(true);
  // Inset yellow margin spots (#ecda85) sit inside the dark leading-edge border (#332e24).
  let swSpots = 0;
  const tf = OUTLINES.tailed.fore;
  const tf0 = held(tf[0], 0, tf.length), tf1 = held(tf[1], 1, tf.length), tf2 = held(tf[2], 2, tf.length);
  for (let s = 15; s < 45; s++) {
    const t = s / 50;
    const u = (1 - t) * (1 - t) * tf0[0] + 2 * t * (1 - t) * tf1[0] + t * t * tf2[0];
    const v = (1 - t) * (1 - t) * tf0[1] + 2 * t * (1 - t) * tf1[1] + t * t * tf2[1];
    if (nearPx(swallowtail, cx + 0.9 * (u * W - cx), cy + 0.9 * (v * H - cy), "#ecda85", 1, 16)) swSpots++;
  }
  expect(swSpots).toBeGreaterThan(2);
});

test("buckeye, zebra, morpho, and sulphur undersides match their bands, eyespots, and margins", () => {
  const buckeye = surfaceData(SpeciesId.Buckeye, WingSurface.Lower);
  expect(near(buckeye, 0.66, 0.2, "#e4d8b8", 2, 10)).toBe(true);
  expect(near(buckeye, 0.78, 0.3, "#5c4aa8", 5, 18)).toBe(true);
  expect(near(buckeye, 0.76, 0.15, "#5c4aa8", 3, 25)).toBe(true);
  expect(near(buckeye, 0.28, 0.26, "#c47740", 2, 10)).toBe(true);
  expect(near(buckeye, 0.41, 0.24, "#c47740", 2, 10)).toBe(true);
  expect(anyNear(buckeye, 0.39, 0.73, 2, r => r <= 158)).toBe(true);
  expect(anyNear(buckeye, 0.39, 0.73, 2, r => r < 105)).toBe(false);
  expect(near(buckeye, 0.58, 0.7, "#5c4939", 2, 12)).toBe(true);
  // Forewing margin (#8b7056) differs from the preceding forewing orange bars (#c47740).
  expect(near(buckeye, 0.915, 0.29, "#8b7056", 3, 10)).toBe(true);

  const zebra = surfaceData(SpeciesId.Zebra, WingSurface.Lower);
  expect(near(zebra, 0.55, 0.22, "#e9dfac", 2, 10)).toBe(true);
  expect(near(zebra, 0.12, 0.37, "#b7372e", 2, 12)).toBe(true);
  expect(near(zebra, 0.14, 0.56, "#b7372e", 2, 12)).toBe(true);

  const morpho = surfaceData(SpeciesId.Morpho, WingSurface.Lower);
  expect(near(morpho, 0.58, 0.3, "#bda27c", 2, 10)).toBe(true);
  expect(near(morpho, 0.3, 0.65, "#bda27c", 2, 10)).toBe(true);
  // Three concentric rings of Morpho's ventral eyespot (r=16 at 0.64, 0.64) plus forewing spot and tight margin check.
  expect(nearPx(morpho, 0.74 * W, 0.32 * H, "#eee5d4", 1, 10)).toBe(true);
  expect(nearPx(morpho, 0.64 * W, 0.64 * H, "#eee5d4", 1, 10)).toBe(true);
  expect(nearPx(morpho, 0.64 * W + 8, 0.64 * H, "#38291f", 1, 10)).toBe(true);
  expect(nearPx(morpho, 0.64 * W + 14, 0.64 * H, "#d4b88a", 1, 10)).toBe(true);
  expect(near(morpho, 0.915, 0.29, "#bb9972", 3, 4)).toBe(true);

  const sulphur = surfaceData(SpeciesId.Sulphur, WingSurface.Lower);
  expect(near(sulphur, 0.7, 0.26, "#ae795e", 2, 18)).toBe(true);
  expect(near(sulphur, 0.57, 0.6, "#ae795e", 2, 18)).toBe(true);
  expect(near(sulphur, 0.5, 0.3, "#655940", 2, 10)).toBe(true);
  expect(near(unclipped(sulphurLower, false), 0.5, 0.3, "#655940", 1, 20)).toBe(false);
  expect(nearPx(sulphur, 0.36 * W, 0.64 * H, "#f3eed8", 1, 10)).toBe(true);
  expect(nearPx(sulphur, 0.36 * W + 8.5, 0.64 * H, "#bd856e", 1, 12)).toBe(true);
  expect(nearPx(sulphur, 0.43 * W, 0.6 * H, "#f3eed8", 1, 12)).toBe(true);
  expect(nearPx(sulphur, 0.43 * W + 4, 0.6 * H, "#bd856e", 1, 16)).toBe(true);
  expect(near(sulphur, 0.896, 0.314, "#b58b72", 3, 18)).toBe(true);
});

test("gulf, cloak, malachite, and birdwing undersides match their patches, tilt, veins, and margins", () => {
  const gulf = surfaceData(SpeciesId.Gulf, WingSurface.Lower);
  // Two spots must both hold silver interiors (proving beginPath separated loop iterations).
  expect(near(gulf, 0.32, 0.32, "#f3f2df", 1, 10)).toBe(true);
  const gx = 0.48 * W, gy = 0.29 * H;
  for (const [dx, dy] of [[0, 0], [-3, -4], [3, -4], [-3, 4], [3, 4], [4, 6.5]] as const) {
    expect(nearPx(gulf, gx + dx, gy + dy, "#f3f2df", 1, 12)).toBe(true);
  }
  for (const [dx, dy] of [[0, -9], [0, 9], [-7, 0], [7, 0], [-4, 6.5], [3.5, 8.5]] as const) {
    expect(nearPx(gulf, gx + dx, gy + dy, "#513c2d", 1, 15)).toBe(true);
  }
  // Opposite tilt quadrant (-3.5, +8.5) lies outside the -0.3 tilted dark rim on the orange ground.
  expect(nearPx(gulf, gx - 3.5, gy + 8.5, "#513c2d", 0, 20)).toBe(false);
  expect(near(gulf, 0.935, 0.285, "#8b6c48", 3, 14)).toBe(true);

  const cloak = surfaceData(SpeciesId.Cloak, WingSurface.Lower);
  expect(anyNear(cloak, 0.39, 0.73, 2, r => r >= 110)).toBe(true);
  expect(near(cloak, 0.61, 0.32, "#ad9c81", 2, 16)).toBe(true);
  expect(near(unclipped(cloakLower, false), 0.61, 0.32, "#ad9c81", 1, 15)).toBe(false);
  expect(near(cloak, 0.7, 0.81, "#c8bca1", 3, 10)).toBe(true);

  const malachite = surfaceData(SpeciesId.Malachite, WingSurface.Lower);
  expect(near(malachite, 0.3, 0.3, "#b6d88c", 2, 10)).toBe(true);
  expect(near(malachite, 0.32, 0.62, "#b6d88c", 2, 10)).toBe(true);
  expect(near(malachite, 0.922, 0.287, "#b28c55", 1, 8)).toBe(true);
  expect(anyNear(malachite, 0.922, 0.287, 1, r => r < 60)).toBe(false);

  const birdwing = surfaceData(SpeciesId.Birdwing, WingSurface.Lower);
  const blueVein = (r: number, _g: number, b: number): boolean => b > 105 && b > r + 35;
  // Sliced veins: fore vein 2 and hind vein 1 are blue; excluded fore vein 0 and hind vein 4 stay dark.
  expect(anyNear(birdwing, 0.5175, 0.295, 2, blueVein)).toBe(true);
  expect(anyNear(birdwing, 0.305, 0.25, 2, blueVein)).toBe(false);
  expect(anyNear(birdwing, 0.609, 0.609, 2, blueVein)).toBe(true);
  expect(anyNear(birdwing, 0.199, 0.679, 2, blueVein)).toBe(false);
  expect(near(birdwing, 0.29, 0.53, "#d5dfd8", 2, 12)).toBe(true);
  expect(near(birdwing, 0.32, 0.59, "#709c75", 2, 12)).toBe(true);
  expect(near(unclipped(birdwingLower, true), 0.32, 0.59, "#709c75", 1, 20)).toBe(false);
});
