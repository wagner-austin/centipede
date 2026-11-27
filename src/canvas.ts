/**
 * Painted textures: a canvas and its 2D context, and a texture made from a canvas.
 */
import * as THREE from "three";

/** A canvas with its 2D context. */
export interface Paint {
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
}

/**
 * A fresh canvas of the given size and its 2D context.
 *
 * Args:
 *   width (number): pixels across.
 *   height (number): pixels down.
 *
 * Returns:
 *   Paint: the canvas and its context.
 *
 * Raises:
 *   Error: CANVAS_2D_UNAVAILABLE when the browser gives no 2D context.
 */
export function paint(width: number, height: number): Paint {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  return { canvas, g: context2d(canvas) };
}

/**
 * A canvas's 2D context.
 *
 * Args:
 *   canvas (HTMLCanvasElement): the canvas.
 *
 * Returns:
 *   CanvasRenderingContext2D: its 2D context.
 *
 * Raises:
 *   Error: CANVAS_2D_UNAVAILABLE when the browser gives none, as it does for a canvas already drawing with WebGL.
 */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("CANVAS_2D_UNAVAILABLE: the browser gave no 2D context for a texture");
  return g;
}

/** CSS rgba() of an "r,g,b" triple at alpha a. */
export const rgba = (rgb: string, a: number): string => `rgba(${rgb},${a})`;

/**
 * A texture of a painted canvas.
 *
 * Args:
 *   canvas (HTMLCanvasElement): what was painted.
 *   srgb (boolean): whether it holds colours (sRGB) rather than data such as a bump map.
 *   anisotropy (number): texture filtering quality at grazing angles (1 is none).
 *
 * Returns:
 *   THREE.CanvasTexture: the texture.
 */
export function canvasTexture(canvas: HTMLCanvasElement, srgb: boolean, anisotropy = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
