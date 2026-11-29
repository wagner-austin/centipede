import { expect, test } from "vitest";
import { groundGeometry } from "../src/ground-mesh.js";
import { GRAVEL_FAR, GRAVEL_NEAR, fadeGravel, gravelInRange, gravelMaterial } from "../src/gravel-detail.js";
import { terrainHeight } from "../src/terrain.js";
import { seededRandom } from "../src/world/random.js";

test("nearby ground retains all original vertices at five-sixths spacing", () => {
  const geometry = groundGeometry(), p = geometry.getAttribute("position");
  const xs = [...new Set(Array.from({ length: p.count }, (_, i) => p.getX(i)))].sort((a, b) => a - b);
  const near = xs.filter(x => Math.abs(x) <= 40);
  expect(near).toHaveLength(97);
  near.forEach((x, i) => expect(x).toBeCloseTo(-40 + i * 5 / 6, 4));
  expect(xs[0]).toBe(-130);
  expect(xs.at(-1)).toBe(130);
  geometry.dispose();
});

test("ground triangles cover the full square once and face upward", () => {
  const geometry = groundGeometry(), p = geometry.getAttribute("position"), ix = geometry.index;
  if (ix === null) throw new Error("missing ground indices");
  let area = 0;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2);
    const twiceArea = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a))
      - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
    expect(twiceArea).toBeGreaterThan(0);
    area += twiceArea / 2;
  }
  expect(area).toBeCloseTo(260 * 260, 3);
  expect(ix.count / 3).toBeLessThan(90_000);
  geometry.dispose();
});

test("the coarser distant triangles stay within 0.04 units of the unchanged terrain", () => {
  const geometry = groundGeometry(), p = geometry.getAttribute("position"), ix = geometry.index;
  if (ix === null) throw new Error("missing ground indices");
  const rng = seededRandom(20261128);
  let largest = 0;
  for (let n = 0; n < 20_000; n++) {
    const t = Math.floor(rng() * ix.count / 3) * 3;
    const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2);
    const s = Math.sqrt(rng()), u = 1 - s, v = rng() * s, w = 1 - u - v;
    const dx = Math.floor(rng() * 80) * 25, dz = Math.floor(rng() * 80) * 25;
    const x = dx + u * p.getX(a) + v * p.getX(b) + w * p.getX(c);
    const z = dz + u * p.getZ(a) + v * p.getZ(b) + w * p.getZ(c);
    const drawn = u * terrainHeight(dx + p.getX(a), dz + p.getZ(a))
      + v * terrainHeight(dx + p.getX(b), dz + p.getZ(b))
      + w * terrainHeight(dx + p.getX(c), dz + p.getZ(c));
    largest = Math.max(largest, Math.abs(drawn - terrainHeight(x, z)));
  }
  expect(largest).toBeLessThan(0.04);
  geometry.dispose();
});

test("ground lies flat at y 0, every normal straight up and every vertex white, one of each a vertex", () => {
  const geometry = groundGeometry(), p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), c = geometry.getAttribute("color");
  expect([n.count, n.itemSize, c.count, c.itemSize]).toStrictEqual([p.count, 3, p.count, 3]);
  for (let k = 0; k < p.count; k++) {
    expect(p.getY(k)).toBe(0);
    expect([n.getX(k), n.getY(k), n.getZ(k)]).toStrictEqual([0, 1, 0]);
    expect([c.getX(k), c.getY(k), c.getZ(k)]).toStrictEqual([1, 1, 1]);
  }
  geometry.dispose();
});

test("gravel fades from whole at 10 units to nothing at 24, with the published grit's roughness, 0.9", () => {
  // the module's stated distances, and chunks.ts's grit material on main
  expect([GRAVEL_NEAR, GRAVEL_FAR]).toStrictEqual([10, 24]);
  expect(gravelMaterial().roughness).toBe(0.9);
});

test("gravel counts a chunk in range exactly while its nearest point is under GRAVEL_FAR away, along either axis or across a corner", () => {
  // a chunk from (100, 200) to (125, 225); 24 squared is 576
  for (const [x, z, want] of [
    [110, 225 + 23.99, true], [110, 225 + 24, false], [110, 200 - 23.99, true], [110, 200 - 24, false],
    [125 + 23.99, 210, true], [125 + 24, 210, false], [100 - 23.99, 210, true], [100 - 24, 210, false],
    // across a corner: 14 and 19 off is 557 squared, in; 15 and 19 is 586, out; and a point inside it
    [125 + 14, 225 + 19, true], [125 + 15, 225 + 19, false], [100 - 14, 200 - 19, true], [100 - 15, 200 - 19, false], [112, 212, true],
  ] as const) expect(gravelInRange(x, z, 100, 200, 25)).toBe(want);
});

test("gravel's fade is the material's, and is refused a shader with no begin_vertex chunk to scale", () => {
  expect(gravelMaterial().onBeforeCompile).toBe(fadeGravel);
  expect(() => fadeGravel({ uniforms: {}, vertexShader: "void main() {}" })).toThrow("GRAVEL_SHADER: the vertex shader has no begin_vertex chunk to scale");
});

test("gravel culling never discards a chunk containing a point inside the fade radius, including wrapped chunks", () => {
  const rng = seededRandom(6032);
  for (let i = 0; i < 10_000; i++) {
    const ox = Math.floor(rng() * 240 - 120) * 25, oz = Math.floor(rng() * 240 - 120) * 25;
    const px = ox + rng() * 25, pz = oz + rng() * 25;
    const angle = rng() * Math.PI * 2, radius = rng() * 23.9;
    expect(gravelInRange(px + Math.cos(angle) * radius, pz + Math.sin(angle) * radius, ox, oz, 25)).toBe(true);
    expect(gravelInRange(ox + 50, oz + 50, ox, oz, 25)).toBe(false);
    expect(gravelInRange(ox - 25, oz - 25, ox, oz, 25)).toBe(false);
  }
});
