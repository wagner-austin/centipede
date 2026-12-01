/**
 * The delivered trees as closed solids, for the climbing oracle (capsule-oracle.ts), built from the
 * meshes the scene draws and nothing the game's contact queries compute (board task 389b1076,
 * obligation (d) of post 7a5f354c).
 *
 * A tree is drawn as parts (tree-mesh.ts), each re-indexed, so a solid's vertices are welded back
 * together by their world positions, which a part computes identically for a vertex it shares with
 * another. A scan is cut where its ground was, and the game closes that cut under the soil
 * (tree-scan.ts's closeCut), so what is drawn is already a solid. It is held to what the oracle's
 * sign needs, and nothing is added to it:
 * - the surface is closed, every edge walked as often one way as the other;
 * - it faces outward, its signed volume positive;
 * - it is embedded: no two triangles meet except at the corners or edge they share (tri-contact.ts),
 *   checked over a hash of the triangles' bounds.
 * - it is a surface: no edge is walked more than once each way, which would be two sheets of bark
 *   touching along it, where no one side is outside.
 * Any failure throws by name before the oracle reads the solid.
 */
import * as THREE from "three";
import { held } from "../../src/util.js";
import { Contact, contact, type P3, type Tri3 } from "./tri-contact.js";

/** A closed solid in world space: welded vertices and triangles, all of them drawn. */
export interface Solid {
  readonly name: string;
  /** x y z of each welded vertex. */
  readonly positions: Float64Array;
  /** Three vertices a triangle, wound counter-clockwise seen from outside. */
  readonly tris: Int32Array;
}

/** Welded vertices and triangles, before they are checked. */
interface Welded { readonly positions: number[]; readonly tris: number[] }

/** A drawn mesh's solid: its tree (the mesh name's first two fields), its component, and its twin's group. */
function solidName(mesh: THREE.Mesh): string {
  const parent = mesh.parent;
  if (parent === null) throw new Error(`SOLID_MESH_UNPLACED: ${mesh.name} is in no group`);
  return `${mesh.name.split(":").slice(0, 2).join(":")}:${String(mesh.userData["component"])}@${String(parent.id)}`;
}

/** The meshes' triangles in world space, welded by position, one set per solid. */
function weld(meshes: readonly THREE.Mesh[]): Map<string, Welded> {
  const out = new Map<string, Welded>(), index = new Map<string, Map<string, number>>(), v = new THREE.Vector3();
  for (const mesh of meshes) {
    const name = solidName(mesh), pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.getIndex();
    if (idx === null) throw new Error(`SOLID_MESH_UNINDEXED: ${mesh.name}`);
    mesh.updateWorldMatrix(true, false);
    const w = out.get(name) ?? { positions: [], tris: [] }, keys = index.get(name) ?? new Map<string, number>();
    out.set(name, w);
    index.set(name, keys);
    const local = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const key = `${String(v.x)},${String(v.y)},${String(v.z)}`, held = keys.get(key);
      if (held !== undefined) { local[i] = held; continue; }
      local[i] = w.positions.length / 3;
      keys.set(key, w.positions.length / 3);
      w.positions.push(v.x, v.y, v.z);
    }
    for (let t = 0; t < idx.count; t++) { const v = idx.getX(t); w.tris.push(held(local[v], v, local.length)); }
  }
  return out;
}

/** Each directed edge's count, keyed u * n + w for n vertices. */
function edgeCounts(tris: readonly number[], n: number): Map<number, number> {
  const count = new Map<number, number>();
  for (let t = 0; t < tris.length; t += 3) for (let c = 0; c < 3; c++) {
    const k = held(tris[t + c], t + c, tris.length) * n + held(tris[t + ((c + 1) % 3)], t + ((c + 1) % 3), tris.length);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return count;
}

const corner = (p: Float64Array, v: number): P3 => ({ x: held(p[v * 3], v * 3, p.length), y: held(p[v * 3 + 1], v * 3 + 1, p.length), z: held(p[v * 3 + 2], v * 3 + 2, p.length) });

/** Triangle t's corners. */
export function triCorners(s: Pick<Solid, "positions" | "tris">, t: number): Tri3 {
  const id = (c: number): number => { const k = t * 3 + c; return held(s.tris[k], k, s.tris.length); };
  return [corner(s.positions, id(0)), corner(s.positions, id(1)), corner(s.positions, id(2))];
}

/** The signed volume the surface encloses, measured from its first vertex: positive when it faces outward. */
export function signedVolume(s: Pick<Solid, "positions" | "tris">): number {
  const o = corner(s.positions, 0);
  let six = 0;
  for (let t = 0; t < s.tris.length / 3; t++) {
    const [p, q, r] = triCorners(s, t), ax = p.x - o.x, ay = p.y - o.y, az = p.z - o.z, bx = q.x - o.x, by = q.y - o.y, bz = q.z - o.z;
    const cx = r.x - o.x, cy = r.y - o.y, cz = r.z - o.z;
    six += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

/** A triangle's bounds, lo x y z then hi x y z. */
function bounds(t: Tri3): readonly number[] {
  return [Math.min(t[0].x, t[1].x, t[2].x), Math.min(t[0].y, t[1].y, t[2].y), Math.min(t[0].z, t[1].z, t[2].z),
    Math.max(t[0].x, t[1].x, t[2].x), Math.max(t[0].y, t[1].y, t[2].y), Math.max(t[0].z, t[1].z, t[2].z)];
}

const overlaps = (a: readonly number[], b: readonly number[]): boolean =>
  held(a[0], 0, a.length) <= held(b[3], 3, b.length) && held(b[0], 0, b.length) <= held(a[3], 3, a.length) && held(a[1], 1, a.length) <= held(b[4], 4, b.length) && held(b[1], 1, b.length) <= held(a[4], 4, a.length) && held(a[2], 2, a.length) <= held(b[5], 5, b.length) && held(b[2], 2, b.length) <= held(a[5], 5, a.length);

/**
 * Throw SOLID_SELF_CROSSING for the first pair of triangles that meet where they share nothing. The
 * triangles are hashed by the cubes their bounds touch, cube side `cell`, and each pair is tested
 * once, in the first cube both are listed in.
 */
function requireEmbedded(s: Solid, cell: number): void {
  const box = Array.from({ length: s.tris.length / 3 }, (_, t) => bounds(triCorners(s, t)));
  const fail = (a: number, b: number): never => {
    const c = triCorners(s, a)[0];
    throw new Error(`SOLID_SELF_CROSSING: ${s.name}'s triangles ${String(a)} and ${String(b)} cross near (${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)})`);
  };
  const test = (a: number, b: number): void => { if (overlaps(held(box[a], a, box.length), held(box[b], b, box.length)) && contact(triCorners(s, a), triCorners(s, b)) === Contact.Crossing) fail(a, b); };
  const cube = (q: number): number => Math.floor(q / cell), hash = new Map<string, number[]>();
  for (let t = 0; t < s.tris.length / 3; t++) {
    const b = held(box[t], t, box.length);
    for (let i = cube(held(b[0], 0, b.length)); i <= cube(held(b[3], 3, b.length)); i++) for (let j = cube(held(b[1], 1, b.length)); j <= cube(held(b[4], 4, b.length)); j++) for (let k = cube(held(b[2], 2, b.length)); k <= cube(held(b[5], 5, b.length)); k++) {
      const key = `${String(i)},${String(j)},${String(k)}`, list = hash.get(key);
      if (list) list.push(t); else hash.set(key, [t]);
    }
  }
  for (const [key, list] of hash) {
    const [ci, cj, ck] = key.split(",").map(Number);
    for (const [m, a] of list.entries()) for (const b of list.slice(m + 1)) {
      const ba = held(box[a], a, box.length), bb = held(box[b], b, box.length);
      // the first cube both are in is the one holding the low corner of their bounds' overlap
      if (cube(Math.max(held(ba[0], 0, ba.length), held(bb[0], 0, bb.length))) === ci && cube(Math.max(held(ba[1], 1, ba.length), held(bb[1], 1, bb.length))) === cj && cube(Math.max(held(ba[2], 2, ba.length), held(bb[2], 2, bb.length))) === ck) test(a, b);
    }
  }
}

/**
 * Every solid the drawn bark meshes make, each checked as drawn.
 *
 * Args:
 *   meshes (readonly THREE.Mesh[]): the drawn bark (TreeField.meshes for the game's).
 *   cell (number): the embedding check's hash cube side, a few of the bark's triangles across.
 *
 * Returns:
 *   Solid[]: one per tree twin and component.
 *
 * Raises:
 *   Error: SOLID_MESH_UNPLACED, SOLID_MESH_UNINDEXED, SOLID_OPEN, SOLID_PINCHED,
 *     SOLID_DEGENERATE_TRIANGLE, SOLID_INSIDE_OUT or SOLID_SELF_CROSSING, naming the solid and where.
 */
export function drawnSolids(meshes: readonly THREE.Mesh[], cell: number): Solid[] {
  const solids: Solid[] = [];
  for (const [name, w] of weld(meshes)) {
    const n = w.positions.length / 3, count = edgeCounts(w.tris, n);
    // closed: every edge walked as often one way as the other
    const open = [...count].filter(([k, c]) => c !== (count.get((k % n) * n + Math.floor(k / n)) ?? 0)).map(([k]) => k);
    if (open.length > 0) {
      const k = held(open[0], 0, open.length);
      throw new Error(`SOLID_OPEN: ${name} walks ${String(open.length)} edges more one way than the other, the first between vertices ${String(Math.floor(k / n))} and ${String(k % n)}`);
    }
    for (const [k, c] of count) {
      if (c > 1) throw new Error(`SOLID_PINCHED: ${name}'s edge between vertices ${String(Math.floor(k / n))} and ${String(k % n)} is walked ${String(c)} times each way`);
    }
    const solid: Solid = { name, positions: Float64Array.from(w.positions), tris: Int32Array.from(w.tris) };
    for (let t = 0; t < solid.tris.length / 3; t++) {
      const [a, b, c] = triCorners(solid, t), ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
      if (uy * vz - uz * vy === 0 && uz * vx - ux * vz === 0 && ux * vy - uy * vx === 0) throw new Error(`SOLID_DEGENERATE_TRIANGLE: ${name}'s triangle ${String(t)} has no area`);
    }
    const volume = signedVolume(solid);
    if (!(volume > 0)) throw new Error(`SOLID_INSIDE_OUT: ${name} encloses ${volume.toExponential(3)}, not a positive volume`);
    requireEmbedded(solid, cell);
    solids.push(solid);
  }
  return solids;
}
