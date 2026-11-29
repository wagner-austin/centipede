/** Shared marking layouts: the two surfaces retain these landmarks while their palettes differ. */
import { P, W, H, band, dots, polygon } from "./wing-paint.js";

/** Green windows of Siproeta stelenes, outlined by the background left between them. */
export function malachitePatches(g: CanvasRenderingContext2D, fore: boolean, color: string): void {
  g.fillStyle = color;
  if (fore) {
    for (const [u, v, rx, ry] of [[0.3, 0.3, 0.12, 0.08], [0.55, 0.36, 0.1, 0.07], [0.62, 0.18, 0.06, 0.05],
      [0.78, 0.2, 0.05, 0.04], [0.86, 0.12, 0.03, 0.03]] as const) {
      g.beginPath(); g.ellipse(...P(u, v), rx * W, ry * H, 0, 0, Math.PI * 2); g.fill();
    }
  } else {
    g.beginPath(); g.ellipse(...P(0.32, 0.62), 0.24 * W, 0.12 * H, 0.2, 0, Math.PI * 2); g.fill();
    dots(g, [[0.66, 0.74], [0.58, 0.84], [0.44, 0.9]], 6, color);
  }
}

/** The pale longitudinal bands of the zebra longwing. */
export function zebraBands(g: CanvasRenderingContext2D, fore: boolean, color: string): void {
  if (fore) {
    band(g, [[0.05, 0.36], [0.55, 0.22], [0.9, 0.2]], 9, color);
    band(g, [[0.12, 0.42], [0.6, 0.34], [0.86, 0.3]], 8, color);
    dots(g, [[0.74, 0.26], [0.82, 0.25]], 3.5, color);
  } else {
    band(g, [[0.06, 0.5], [0.4, 0.5], [0.7, 0.56]], 9, color);
    band(g, [[0.15, 0.62], [0.45, 0.64], [0.62, 0.66]], 6, color);
  }
}

/** Four forewing bars of the yellow eastern tiger swallowtail form. */
export function tigerBars(g: CanvasRenderingContext2D): void {
  g.fillStyle = "#16120c";
  for (const [u0, u1] of [[0.1, 0.16], [0.28, 0.35], [0.48, 0.54], [0.66, 0.7]] as const) {
    polygon(g, [[u0, 0], [u1, 0], [u1 - 0.04, 0.3], [u0 - 0.05, 0.3]]);
  }
}

/** Irregular pale lines over a dark ground: a deterministic bark-like ventral pattern. */
export function mottling(g: CanvasRenderingContext2D, color: string): void {
  // Broken angular marks at several scales, rather than parallel stripes. Coordinates are stable
  // across frames and instances; this is a stylized mottled field, not a sampled specimen photograph.
  for (let mark = 0; mark < 47; mark++) {
    const u = 0.02 + ((mark * 37) % 76) / 100, v = 0.44 + ((mark * 29) % 49) / 100;
    const length = 0.015 + (mark % 4) * 0.013;
    band(g, [[u, v], [u + length, v - 0.012], [u + length * 1.6, v + 0.008]], 1.4, color);
  }
}
