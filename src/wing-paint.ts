/**
 * Painting a butterfly's wings: the canvas each species paints one side of its wings onto (fore and
 * hind wing, root at the left edge, leading edge at the top), the wing outlines it is clipped to, and
 * the strokes species are painted with. Coordinates are (u, v) shares of the canvas.
 */
import { held } from "./util.js";

export const W = 256, H = 296;
/** Which anatomical surface faces the viewer. */
export enum WingSurface { Upper = "upper", Lower = "lower" }

/** An outer border, optionally dotted inside the clipped outline. */
export interface Margin { readonly color: string; readonly width: number; readonly spots: string | null }

/** A surface's markings, clipped independently to forewing and hindwing. */
export interface WingPattern {
  paint(g: CanvasRenderingContext2D, isFore: boolean): void;
  readonly margin: Margin | null;
}
/** A point on the wing canvas, from shares of its width and height. */
export const P = (u: number, v: number): [number, number] => [u * W, v * H];

/** A point as (u, v). */
export interface UV extends ReadonlyArray<number> { readonly 0: number; readonly 1: number; readonly length: 2 }

/** A closed outline through points[0], then quadratic curves through each following pair (control, end). */
export function quadPath(points: readonly UV[]): Path2D {
  const p = new Path2D(), point = (k: number): UV => held(points[k], k, points.length);
  const [u0, v0] = point(0);
  p.moveTo(...P(u0, v0));
  for (let k = 1; k + 1 < points.length; k += 2) {
    const [cu, cv] = point(k), [eu, ev] = point(k + 1);
    p.quadraticCurveTo(...P(cu, cv), ...P(eu, ev));
  }
  p.closePath();
  return p;
}

/** A pair of wing outlines. */
export interface Outline { readonly fore: readonly UV[]; readonly hind: readonly UV[] }

export const OUTLINES = {
  /** A broad nymphalid wing: rounded forewing with a squared tip, scalloped round hindwing. */
  round: {
    fore: [[0, 0.36], [0.45, 0.1], [0.97, 0.05], [1.0, 0.3], [0.72, 0.5], [0.35, 0.5], [0.03, 0.47]],
    hind: [[0.02, 0.44], [0.55, 0.36], [0.76, 0.56], [0.82, 0.86], [0.42, 0.97], [0.1, 0.93], [0.02, 0.6]],
  },
  /** A white's wing: softly rounded all round. */
  soft: {
    fore: [[0, 0.38], [0.4, 0.08], [0.9, 0.1], [1.0, 0.32], [0.7, 0.52], [0.35, 0.52], [0.03, 0.48]],
    hind: [[0.02, 0.46], [0.5, 0.4], [0.72, 0.6], [0.78, 0.86], [0.42, 0.92], [0.12, 0.88], [0.02, 0.62]],
  },
  /** A swallowtail's: a long pointed forewing, a hindwing drawn out into a tail. */
  tailed: {
    fore: [[0, 0.33], [0.5, 0.04], [1.0, 0.04], [0.92, 0.3], [0.7, 0.46], [0.35, 0.47], [0.03, 0.44]],
    hind: [[0.02, 0.42], [0.5, 0.38], [0.7, 0.52], [0.76, 0.7], [0.62, 0.78], [0.66, 0.99], [0.55, 0.98],
      [0.5, 0.82], [0.4, 0.84], [0.1, 0.8], [0.02, 0.56]],
  },
  /** A longwing's: both wings long and narrow. */
  long: {
    fore: [[0, 0.36], [0.5, 0.14], [1.0, 0.16], [1.0, 0.3], [0.75, 0.38], [0.4, 0.44], [0.03, 0.46]],
    hind: [[0.02, 0.45], [0.4, 0.42], [0.72, 0.5], [0.8, 0.64], [0.55, 0.72], [0.25, 0.74], [0.02, 0.6]],
  },
} as const satisfies Record<string, Outline>;

/** A vein: its tip (u, v) and the control point (bu, bv) it curves through from the root. */
export interface Vein extends ReadonlyArray<number> {
  readonly 0: number; readonly 1: number; readonly 2: number; readonly 3: number; readonly length: 4;
}

export const FORE_VEINS: readonly Vein[] = [[0.6, 0.08, 0.3, 0.25], [0.8, 0.07, 0.45, 0.22], [0.95, 0.2, 0.55, 0.28],
  [0.92, 0.33, 0.55, 0.36], [0.82, 0.44, 0.5, 0.42], [0.62, 0.5, 0.4, 0.47]];
export const HIND_VEINS: readonly Vein[] = [[0.7, 0.5, 0.4, 0.45], [0.78, 0.66, 0.45, 0.55], [0.72, 0.8, 0.42, 0.62],
  [0.6, 0.9, 0.35, 0.68], [0.45, 0.96, 0.25, 0.72], [0.28, 0.95, 0.15, 0.75], [0.12, 0.88, 0.06, 0.7]];

/** Veins curving out from the root to each tip. */
export function veins(g: CanvasRenderingContext2D, root: UV, tips: readonly Vein[], color: string, width: number): void {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round";
  for (const [u, v, bu, bv] of tips) {
    g.beginPath(); g.moveTo(...P(root[0], root[1])); g.quadraticCurveTo(...P(bu, bv), ...P(u, v)); g.stroke();
  }
}

/** Round dots of radius r at each point. */
export function dots(g: CanvasRenderingContext2D, pts: readonly UV[], r: number, color: string): void {
  g.fillStyle = color;
  for (const [u, v] of pts) { g.beginPath(); g.arc(...P(u, v), r, 0, Math.PI * 2); g.fill(); }
}

/** An eyespot of radius r: black, gold, black, violet and a pale pupil. */
export function eyespot(g: CanvasRenderingContext2D, u: number, v: number, r: number): void {
  for (const [k, c] of [[1, "#141010"], [0.78, "#e8b440"], [0.6, "#141010"], [0.42, "#5c4aa8"], [0.18, "#f0e8e0"]] as const) {
    g.fillStyle = c; g.beginPath(); g.arc(...P(u, v), r * k, 0, Math.PI * 2); g.fill();
  }
}

/** A thick stroke through the points. */
export function band(g: CanvasRenderingContext2D, pts: readonly UV[], width: number, color: string): void {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath();
  for (const [u, v] of pts) g.lineTo(...P(u, v));
  g.stroke();
}

/** The ground colour: color0 at the wing root, deepening to color1 outward. */
export function fill(g: CanvasRenderingContext2D, color0: string, color1: string): void {
  const grad = g.createRadialGradient(...P(0.05, 0.45), 8, ...P(0.3, 0.5), 240);
  grad.addColorStop(0, color0); grad.addColorStop(1, color1);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
}

/** A closed polygon through the points, filled with the current fill style. */
export function polygon(g: CanvasRenderingContext2D, pts: readonly UV[]): void {
  g.beginPath();
  for (const [u, v] of pts) g.lineTo(...P(u, v));
  g.closePath(); g.fill();
}

/** A soft dark dusting at the wing root, of the given rgb and alpha, reaching r pixels. */
export function rootDust(g: CanvasRenderingContext2D, rgb: string, alpha: number, r: number): void {
  const base = g.createRadialGradient(...P(0, 0.45), 2, ...P(0, 0.45), r);
  base.addColorStop(0, `rgba(${rgb},${alpha})`); base.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
}
