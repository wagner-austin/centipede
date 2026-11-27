// Times StoneField.add for a synthetic dome-shaped stone, split into its parts.
import { StoneField, stoneShape } from "../centipede/js/stones.js";
import { terrainHeight } from "../centipede/js/terrain.js";

// a low dome of radius r, height h, as a triangle fan
function dome(r, h, n = 48, rings = 8) {
  const tris = [];
  const pt = (k, ring) => {
    const a = (k / n) * Math.PI * 2, rr = (ring / rings) * r;
    return [Math.cos(a) * rr, h * (1 - (rr / r) ** 2), Math.sin(a) * rr];
  };
  for (let ring = 0; ring < rings; ring++) for (let k = 0; k < n; k++) {
    const a = pt(k, ring), b = pt(k + 1, ring), c = pt(k, ring + 1), d = pt(k + 1, ring + 1);
    tris.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  return new Float32Array(tris);
}
const shape = stoneShape(dome(0.5, 0.22), 0.5, 0.22);
console.log("grid", shape.nB, "x", shape.nB);
const f = new StoneField();
for (let k = 0; k < 5; k++) f.add(shape, k * 3, 0, 0);   // warm up
let t0 = performance.now();
for (let k = 0; k < 40; k++) f.add(shape, k * 3, 0, 10);
console.log("add ms", ((performance.now() - t0) / 40).toFixed(2));
t0 = performance.now();
let s = 0;
for (let k = 0; k < 40; k++) for (let i = 0; i < shape.nB * shape.nB; i++) s += terrainHeight(i * 0.03, k);
console.log("terrain part ms", ((performance.now() - t0) / 40).toFixed(2), s > 0);
