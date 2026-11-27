/**
 * Leaf litter lying on the soil: one pale, warm leaf texture tinted per instance, on a curled card.
 */
import * as THREE from "three";
import { paint } from "./canvas.ts";
import type { Uniform } from "./util.ts";

/** Multipliers on the leaf's warm brown: rust, chestnut, ochre, dark umber, tan. */
export const LITTER_TINTS = [[1, 0.8, 0.62], [0.9, 0.66, 0.5], [1, 0.92, 0.66], [0.62, 0.48, 0.38], [0.95, 0.85, 0.7]] as const;

/** A fallen leaf: a pale warm gradient with blotches of decay, a midrib and veins. */
export function litterCanvas(rng: Uniform): HTMLCanvasElement {
  const w = 256, h = 384, { canvas, g } = paint(w, h);
  const outline = (): void => {
    g.beginPath();
    g.moveTo(w / 2, h * 0.04);
    g.bezierCurveTo(w * 0.98, h * 0.3, w * 0.86, h * 0.78, w / 2, h * 0.92);
    g.bezierCurveTo(w * 0.14, h * 0.78, w * 0.02, h * 0.3, w / 2, h * 0.04);
    g.closePath();
  };
  outline();
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "hsl(30, 52%, 44%)");
  grad.addColorStop(1, "hsl(22, 46%, 30%)");
  g.fillStyle = grad; g.fill();
  g.save(); outline(); g.clip();
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${rng() < 0.5 ? "40,24,10" : "120,80,30"},${0.08 + rng() * 0.14})`;
    g.beginPath(); g.arc(rng() * w, rng() * h, 4 + rng() * 22, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(240,210,150,0.55)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(w / 2, h * 0.04); g.lineTo(w / 2, h); g.stroke();
  g.lineWidth = 1.4; g.strokeStyle = "rgba(230,200,140,0.4)";
  for (let k = 1; k < 9; k++) {
    const y = h * (0.1 + k * 0.085);
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(w / 2, y);
      g.quadraticCurveTo(w / 2 + s * w * 0.2, y - h * 0.03, w / 2 + s * w * 0.4, y - h * 0.09);
      g.stroke();
    }
  }
  g.restore();
  return canvas;
}

/** A leaf card lying flat, its edges curled up and gently arched. */
export function litterGeometry(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(0.62, 0.93, 8, 12);
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, 0.22 * x * x + 0.05 * Math.cos(z * 3.3) + 0.04);
  }
  g.computeVertexNormals();
  return g;
}
