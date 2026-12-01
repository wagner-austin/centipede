/**
 * What the bark oracle (bark-oracle.ts) cannot judge, since it reads only bark within a cell of a point:
 * whether a point lies deep inside a tree. Like it, this reads only the delivered meshes.
 *
 * - A scanned tree is closed above its soil (its only open edges are where it is cut, under the soil):
 *   a point is inside it when a ray from it along +x crosses the tree's cross-section at the point's
 *   height an odd number of times. Its limbs are part of the same closed surface.
 * - The highest bark over a point in plan says whether bark stands over it at all.
 *
 * The same cross-section gives a trunk's girth as a tape reads it: the perimeter of its convex hull.
 */
import * as THREE from "three";
import { held } from "../../src/util.js";

/** Hash cell side, in plan for roots and in height for trunks. */
const CELL = 2;

interface Tri { readonly a: THREE.Vector3; readonly b: THREE.Vector3; readonly c: THREE.Vector3; readonly solid: string }

/** One piece of a cross-section: a segment in plan, and the solid it is cut from. */
export interface Cut { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number; readonly solid: string }

/** A cell's own number in plan: each index offset into [0, 8192). */
const key = (i: number, k: number): number => (i + 4096) * 8192 + (k + 4096);

/** The solid a mesh is a piece of: its tree's name and its component, as the bark oracle names it. */
export const solidOf = (mesh: THREE.Mesh): string => `${mesh.name.split(":").slice(0, 2).join(":")}:${String(mesh.userData["component"])}`;

/** Every triangle of a mesh in world space. */
function worldTriangles(mesh: THREE.Mesh): Tri[] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.getIndex(), solid = solidOf(mesh);
  if (idx === null) throw new Error(`BARK_MESH_UNINDEXED: ${mesh.name}`);
  const v = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
  const out: Tri[] = [];
  for (let t = 0; t < idx.count; t += 3) out.push({ a: v(idx.getX(t)), b: v(idx.getX(t + 1)), c: v(idx.getX(t + 2)), solid });
  return out;
}

/** The height over (x, z) of triangle t's plane where (x, z) lies inside it in plan, or null. */
function heightOver(t: Tri, x: number, z: number): number | null {
  const { a, b, c } = t;
  const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  if (d === 0) return null;
  const wa = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
  const wb = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
  const wc = 1 - wa - wb;
  if (wa < 0 || wb < 0 || wc < 0) return null;
  return wa * a.y + wb * b.y + wc * c.y;
}

/** Where triangle t crosses the plane at height y, as a segment in plan, or null if it does not. */
function cut(t: Tri, y: number): Cut | null {
  const pts: [number, number][] = [];
  for (const [p, q] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as const) {
    if ((p.y > y) === (q.y > y)) continue;
    const f = (y - p.y) / (q.y - p.y);
    pts.push([p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f]);
  }
  const [s, e] = pts;
  if (s === undefined || e === undefined) return null;
  return { x0: s[0], z0: s[1], x1: e[0], z1: e[1], solid: t.solid };
}

export class BarkSections {
  /** Bark triangles by the plan cells they cover, by the height cells they span, and by the height and z cells, for a ray along +x at one z. */
  private readonly plan = new Map<number, Tri[]>();
  private readonly trunks = new Map<number, Tri[]>();
  private readonly trunkRows = new Map<number, Tri[]>();
  private readonly read = new Set<THREE.Mesh>();

  /** Read every bark mesh not yet read: its triangles hashed in plan, by height, and by height and z. */
  index(meshes: readonly THREE.Mesh[]): void {
    for (const mesh of meshes) {
      if (this.read.has(mesh)) continue;
      this.read.add(mesh);
      for (const t of worldTriangles(mesh)) {
        const xs = [t.a.x, t.b.x, t.c.x], ys = [t.a.y, t.b.y, t.c.y], zs = [t.a.z, t.b.z, t.c.z];
        const lo = (v: number[]): number => Math.floor(Math.min(...v) / CELL), hi = (v: number[]): number => Math.floor(Math.max(...v) / CELL);
        for (let i = lo(xs); i <= hi(xs); i++) for (let k = lo(zs); k <= hi(zs); k++) push(this.plan, key(i, k), t);
        for (let j = lo(ys); j <= hi(ys); j++) {
          push(this.trunks, j, t);
          for (let k = lo(zs); k <= hi(zs); k++) push(this.trunkRows, key(j, k), t);
        }
      }
    }
  }

  /**
   * The highest bark over (x, z) in plan lower than `below`, and the solid it belongs to, or null where
   * no bark lies over it that low: a limb high overhead is bark over the point too.
   */
  barkOver(x: number, z: number, below = Infinity): { readonly y: number; readonly solid: string } | null {
    let best: { y: number; solid: string } | null = null;
    const cell = this.plan.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (cell === undefined) return null;
    for (const t of cell) {
      const y = heightOver(t, x, z);
      if (y !== null && y < below && (best === null || y > best.y)) best = { y, solid: t.solid };
    }
    return best;
  }

  /** Every trunk's cross-section at height y. */
  section(y: number): Cut[] {
    const out: Cut[] = [], cell = this.trunks.get(Math.floor(y / CELL));
    if (cell === undefined) return out;
    for (const t of cell) {
      const c = cut(t, y);
      if (c !== null) out.push(c);
    }
    return out;
  }

  /**
   * The trunk (x, y, z) is inside, by the parity of its section's crossings of a ray along +x, or null.
   * Only triangles spanning the point's z can cross that ray, so only its height and z cell is cut.
   */
  inTrunk(x: number, y: number, z: number): string | null {
    const crossings = new Map<string, number>(), cell = this.trunkRows.get(key(Math.floor(y / CELL), Math.floor(z / CELL)));
    if (cell === undefined) return null;
    for (const t of cell) {
      const c = cut(t, y);
      if (c === null || (c.z0 > z) === (c.z1 > z)) continue;
      if (c.x0 + ((z - c.z0) * (c.x1 - c.x0)) / (c.z1 - c.z0) <= x) continue;
      const n = crossings.get(c.solid);
      crossings.set(c.solid, n === undefined ? 1 : n + 1);
    }
    for (const [solid, n] of crossings) if (n % 2 === 1) return solid;
    return null;
  }

  /** The solid p is deep inside, by its section's parity, or null. */
  inside(p: THREE.Vector3): string | null {
    return this.inTrunk(p.x, p.y, p.z);
  }
}

function push(map: Map<number, Tri[]>, k: number, t: Tri): void {
  const list = map.get(k);
  if (list) list.push(t); else map.set(k, [t]);
}

/** The perimeter of the convex hull of points in plan (Andrew's monotone chain). */
export function hullPerimeter(points: readonly (readonly [number, number])[]): number {
  const p = [...points].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const turn = (o: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: (readonly [number, number])[]): (readonly [number, number])[] => {
    const h: (readonly [number, number])[] = [];
    for (const q of list) {
      while (h.length >= 2 && turn(held(h[h.length - 2], h.length - 2, h.length), held(h[h.length - 1], h.length - 1, h.length), q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  const hull = [...half(p), ...half([...p].reverse())];
  let sum = 0;
  hull.forEach((q, i) => { const r = held(hull[(i + 1) % hull.length], (i + 1) % hull.length, hull.length); sum += Math.hypot(r[0] - q[0], r[1] - q[1]); });
  return sum;
}
