/**
 * The work of a bark search (src/bark-nearest.ts barkNearest) round a rippled tube, a trunk's bark in
 * miniature, counted against a
 * reference that follows its stated rule plainly: every cube of the box within reach is looked up; the
 * cubes that hold triangles and lie within reach are read nearest first, until one lies farther than the
 * nearest triangle found; and in each, a triangle is measured unless its bounding sphere keeps farther
 * off than that. The reference measures with the closest point worked from the triangle's plane and
 * edges, not three.js's, and never reads the search's own answer; the nearest it finds agrees too.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { tableSlot } from "../src/int-table.js";
import { barkNearest, newBarkHit } from "../src/bark-nearest.js";
import type { TrunkMesh } from "../src/tree-scan.js";
import { HASH_CELL, METRE, WOOD_REACH, boundingSpheres, buildScan, hashKey, standTree, type ScanModel, type TreeShape } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/**
 * A trunk's bark in miniature, in metres: an open tube 20 cm tall about the foot, of 48 sides by 40
 * rings, each vertex's radius 5 cm give or take 1 cm, so its triangles (some 6 mm across) lie at every
 * slant, many to a 2 cm hash cube, as a scan's do.
 */
function rippledTube(): TrunkMesh {
  const rng = seededRandom(7), sides = 48, rings = 40, positions: number[] = [], indices: number[] = [];
  for (let r = 0; r <= rings; r++) for (let s = 0; s < sides; s++) {
    const a = (s / sides) * 2 * Math.PI, radius = 0.05 + (rng() - 0.5) * 0.02;
    positions.push(Math.cos(a) * radius, -0.01 + (r / rings) * 0.2, Math.sin(a) * radius);
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < sides; s++) {
    const a = r * sides + s, b = r * sides + ((s + 1) % sides);
    indices.push(a, a + sides, b, b, a + sides, b + sides);
  }
  return { positions: Float32Array.from(positions), normals: new Float32Array(positions.length), uvs: new Float32Array((positions.length / 3) * 2), indices: Uint32Array.from(indices) };
}


interface V { x: number; y: number; z: number }
const v3 = (x: number, y: number, z: number): V => ({ x, y, z });
const sub = (a: V, b: V): V => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: V): number => Math.sqrt(dot(a, a));
const along = (a: V, d: V, t: number): V => v3(a.x + d.x * t, a.y + d.y * t, a.z + d.z * t);
const corner = (m: ScanModel, t: number, c: number): V => {
  const C = m.corners, x = t * 9 + c * 3, y = x + 1, z = x + 2;
  return v3(held(C[x], x, C.length), held(C[y], y, C.length), held(C[z], z, C.length));
};

/** The distance from p to triangle (a, b, c): to its plane where p falls over it, else to its nearest edge. */
function distance(p: V, a: V, b: V, c: V): number {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d00 = dot(ab, ab), d01 = dot(ab, ac), d11 = dot(ac, ac), d20 = dot(ap, ab), d21 = dot(ap, ac), den = d00 * d11 - d01 * d01;
  const s = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
  if (den > 0 && s >= 0 && w >= 0 && s + w <= 1) return len(sub(p, along(along(a, ab, s), ac, w)));
  const edge = (e0: V, e1: V): number => {
    const e = sub(e1, e0), l = dot(e, e), t = l > 0 ? Math.min(1, Math.max(0, dot(sub(p, e0), e) / l)) : 0;
    return len(sub(p, along(e0, e, t)));
  };
  return Math.min(edge(a, b), edge(b, c), edge(c, a));
}

/** Independent economies: stopping past the nearest cube, bounding spheres, and unique triangles. */
interface Economies { stop: boolean; spheres: boolean; deduplicate: boolean }

/** The work the rule asks at scan point p within reach r (scan metres), and the nearest distance it finds. */
function rule(m: ScanModel, p: V, r: number, keep: Economies): { cubes: number; read: number; measured: number; nearest: number } {
  const cell = (q: number): number => Math.floor(q / HASH_CELL), out = { cubes: 0, read: 0, measured: 0, nearest: Infinity };
  const lo = v3(held(m.lo[0], 0, m.lo.length), held(m.lo[1], 1, m.lo.length), held(m.lo[2], 2, m.lo.length)), hi = v3(held(m.hi[0], 0, m.hi.length), held(m.hi[1], 1, m.hi.length), held(m.hi[2], 2, m.hi.length));
  if (p.x < lo.x - r || p.x > hi.x + r || p.y < lo.y - r || p.y > hi.y + r || p.z < lo.z - r || p.z > hi.z + r) return out;
  // how far p is from [c, c + 1) cubes along one axis
  const gap = (q: number, c: number): number => Math.max(c * HASH_CELL - q, 0, q - (c + 1) * HASH_CELL);
  const cubes: { d: number; slot: number }[] = [];
  for (let i = cell(p.x - r); i <= cell(p.x + r); i++) for (let j = cell(p.y - r); j <= cell(p.y + r); j++) for (let k = cell(p.z - r); k <= cell(p.z + r); k++) {
    out.cubes++;
    const slot = tableSlot(m.hash, hashKey(i, j, k)), d = Math.hypot(gap(p.x, i), gap(p.y, j), gap(p.z, k));
    if (slot !== -1 && d <= r) cubes.push({ d, slot });
  }
  // nearest first; of cubes as near, in the order they were looked up (a stable sort)
  cubes.sort((a, b) => a.d - b.d);
  let best = r;
  const seen = new Set<number>();
  for (const { d, slot } of cubes) {
    if (keep.stop && d > best) break;
    out.read++;
    for (const t of m.hash.items.subarray(held(m.hash.start[slot], slot, m.hash.start.length), held(m.hash.end[slot], slot, m.hash.end.length))) {
      if (keep.deduplicate && seen.has(t)) continue;
      seen.add(t);
      const S = m.spheres, x = t * 4, y = x + 1, z = x + 2, r = x + 3;
      const centre = v3(held(S[x], x, S.length), held(S[y], y, S.length), held(S[z], z, S.length));
      if (keep.spheres && len(sub(p, centre)) - held(S[r], r, S.length) > best) continue;
      out.measured++;
      const d = distance(p, corner(m, t, 0), corner(m, t, 1), corner(m, t, 2));
      if (d <= best) { best = d; out.nearest = best; }
    }
  }
  return out;
}

describe("a bark search's work", () => {
  // the tube's scan, built afresh for each case (tests/tree-fixtures.ts says why)
  let scan: ScanModel, s: TreeShape;
  beforeEach(() => { scan = buildScan("tube", rippledTube()); s = standTree(scan, 1, 0); });
  const both = { stop: true, spheres: true, deduplicate: false };

  test("agrees with the brute-box rule at every reach while expanding shells and macro pruning save cube lookups and triangle reads", () => {
    const rng = seededRandom(83), p = scan.mesh.positions, reaches = [Infinity, 0.004, 0.012, 0.03];
    let found = 0, unstopped = 0, sphereless = 0, saved = 0, shellSaved = 0;
    for (let q = 0; q < 600; q++) {
      // within 2 cm of a vertex of the mesh (scan metres), at a reach from a hair to past the hash's
      const v = Math.floor(rng() * (p.length / 3)) * 3, off = (): number => (rng() - 0.5) * 0.04;
      const vy = v + 1, vz = v + 2, which = q % 4;
      const pt = v3(held(p[v], v, p.length) + off(), held(p[vy], vy, p.length) + off(), held(p[vz], vz, p.length) + off());
      const reach = held(reaches[which], which, reaches.length), r = Math.min(reach, WOOD_REACH);
      const got = barkNearest(s, pt.x * METRE, pt.y * METRE, pt.z * METRE, reach * METRE, null, newBarkHit()), want = rule(scan, pt, r, both);
      // Upheld claim 0aee517d: keep the old work baseline and independently count unique triangles.
      const unique = rule(scan, pt, r, { ...both, deduplicate: true });
      expect(got.cubes).toBeLessThanOrEqual(unique.cubes);
      expect(got.read).toBeLessThanOrEqual(unique.read);
      expect(got.measured).toBeLessThanOrEqual(unique.measured);
      expect([unique.cubes, unique.read, unique.nearest]).toStrictEqual([want.cubes, want.read, want.nearest]);
      expect(unique.measured).toBeLessThanOrEqual(want.measured);
      saved += want.measured - unique.measured;
      shellSaved += unique.cubes - got.cubes;
      if (want.nearest === Infinity) expect(got.gap).toBe(Infinity);
      else { expect(Math.abs(got.gap) / METRE).toBeCloseTo(want.nearest, 9); found++; }
      if (rule(scan, pt, r, { ...both, stop: false }).read > want.read) unstopped++;
      if (rule(scan, pt, r, { ...both, spheres: false }).measured > want.measured) sphereless++;
    }
    expect(found).toBeGreaterThan(300);
    // without the stop more cubes are read, and without the spheres more triangles measured, at most points
    expect(unstopped).toBeGreaterThan(300);
    expect(sphereless).toBeGreaterThan(300);
    expect(saved).toBeGreaterThan(0);
    expect(shellSaved).toBeGreaterThan(0);
  });

  test("bounds each triangle by the mean of its corners and the farthest of them, over generated triangles", () => {
    const rng = seededRandom(89), tris = Float32Array.from({ length: 9 * 300 }, () => rng() - 0.5), got = boundingSpheres(tris);
    expect(got.length).toBe(4 * 300);
    for (let t = 0; t < 300; t++) {
      // corner k's coordinate a of triangle t
      const coord = (k: number, a: number): number => { const q = t * 9 + 3 * k + a; return held(tris[q], q, tris.length); };
      const c = [0, 1, 2].map(a => (coord(0, a) + coord(1, a) + coord(2, a)) / 3);
      const far = Math.max(...[0, 1, 2].map(k => Math.hypot(...c.map((m, a) => coord(k, a) - m))));
      expect([...got.subarray(t * 4, t * 4 + 4)]).toStrictEqual([...c, far]);
    }
  });
});
