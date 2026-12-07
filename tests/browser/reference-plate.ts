/**
 * The back plates' textures as src/model.ts painted them at 917fdeb (repo centipede), the commit the
 * textured body started from: plateCanvas copied unchanged but for its export and for its tones,
 * which are now an argument. With marks it is the colour map; without, the grain the plates' bump map
 * was made of, which the cuticle normal map replaces. The texture test rebuilds the pre-change plate
 * material from it in 917fdeb's tones to render the body as it was, and holds the delivered colour
 * map to it in the plan's slate tones (docs/plans/body-antennae.md, "The back's colour").
 */
import { paint, rgba } from "../../src/canvas.js";
import { seededRandom } from "../../src/world/random.js";

const CREAM = "226,214,176";

/** A plate's tones: its ground as a CSS colour, then r,g,b triples for the sheen down its middle, the shade at its sides, its blots and its pale punctation. */
export interface PlateTones {
  readonly ground: string;
  readonly sheen: string;
  readonly shade: string;
  readonly blot: string;
  readonly glint: string;
}

/** The tones 917fdeb painted. */
export const TONES_917FDEB: PlateTones = { ground: "#34445e", sheen: "70,100,150", shade: "14,18,32", blot: "10,12,26", glint: "150,180,220" };
/** The plan's slate tones. */
export const TONES_SLATE: PlateTones = { ground: "#4a5a60", sheen: "100,124,134", shade: "16,20,26", blot: "12,14,20", glint: "160,180,200" };

/** The 917fdeb plateCanvas, in the given tones. */
export function referencePlateCanvas(seed: number, marks: boolean, tones: PlateTones): HTMLCanvasElement {
  const rng = seededRandom(seed);
  const n = 256, { canvas, g } = paint(n, n);
  g.fillStyle = tones.ground; g.fillRect(0, 0, n, n);
  const across = g.createLinearGradient(0, 0, n, 0);
  across.addColorStop(0, `rgba(${tones.shade},0.55)`); across.addColorStop(0.35, `rgba(${tones.sheen},0.25)`);
  across.addColorStop(0.65, `rgba(${tones.sheen},0.25)`); across.addColorStop(1, `rgba(${tones.shade},0.55)`);
  g.fillStyle = across; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 18; i++) {
    const x = rng() * n, y = rng() * n, r = 14 + rng() * 26;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(${tones.blot},${0.12 + rng() * 0.14})`); blot.addColorStop(1, `rgba(${tones.blot},0)`);
    g.fillStyle = blot; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  if (marks) {
    const mark = (u: number, v: number, ru: number, rv: number, a: number, rot: number): void => {
      g.save();
      g.translate(n * u, n * v); g.rotate(rot); g.scale(ru / rv, 1);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, n * rv);
      grad.addColorStop(0, rgba(CREAM, a)); grad.addColorStop(0.55, rgba(CREAM, a * 0.85)); grad.addColorStop(1, rgba(CREAM, 0));
      g.fillStyle = grad; g.beginPath(); g.arc(0, 0, n * rv, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    for (const s of [-1, 1]) {
      mark(0.5 + s * 0.27, 0.85, 0.12, 0.055, 0.95, s * 0.25);
      mark(0.5 + s * 0.09, 0.9, 0.035, 0.03, 0.7, 0);
      mark(0.5 + s * 0.43, 0.55, 0.02, 0.2, 0.3, 0);
    }
    g.fillStyle = rgba(CREAM, 0.25); g.fillRect(n * 0.49, n * 0.15, n * 0.02, n * 0.75);
    const rim = g.createLinearGradient(0, 0, 0, n * 0.16);
    rim.addColorStop(0, "rgba(10,12,24,0.75)"); rim.addColorStop(1, "rgba(10,12,24,0)");
    g.fillStyle = rim; g.fillRect(0, 0, n, n * 0.16);
    g.fillStyle = "#0c0e18";
    g.beginPath(); g.ellipse(n * 0.5, n * 0.07, n * 0.035, n * 0.014, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = rng() < 0.6 ? `rgba(10,12,22,${0.06 + rng() * 0.16})` : `rgba(${tones.glint},${0.03 + rng() * 0.08})`;
    g.beginPath(); g.arc(rng() * n, rng() * n, 0.35 + rng() * 0.7, 0, Math.PI * 2); g.fill();
  }
  return canvas;
}
