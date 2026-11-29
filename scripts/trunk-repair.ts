/**
 * Repairing a scanned trunk before it ships (docs/plans/trees.md). Each scan is one closed shell but for
 * the loop at its cut, and the bark search takes a point's side from the face nearest it, so a face
 * doubled back on itself or a fold where the shell passes through itself reads points near it on the
 * wrong side. The import drops every pair of triangles on the same three corners wound opposite ways,
 * which together enclose nothing, then moves each corner of every pair of triangles that cross to the
 * mean of its neighbours until no pair crosses, and refuses a trunk that still crosses itself or walks
 * an edge the same way twice, which is how an edge on more than two triangles shows.
 *
 * Corners are compared welded, by exact position, because a scan repeats a vertex wherever its texture
 * seams, and a moved corner moves every vertex at that position. The pairs that may cross are the ones
 * sharing a cube of the bark search's own hash (tree-shape.ts's buildScan), so the trunk is checked
 * through the structure every contact query reads it by.
 */
import type { TrunkMesh } from "../src/tree-scan.js";
import { buildScan } from "../src/tree-shape.js";
import { held } from "../src/util.js";

/** The most passes of moving crossing corners before the repair refuses the trunk. */
export const RELAX_PASSES = 8;

/** A triangle's edges by its corners, each walked in the triangle's own turn. */
const EDGES = [[0, 1], [1, 2], [2, 0]] as const;

/**
 * Each vertex's position number: vertices at exactly the same position share one, numbered in the
 * order their positions first appear.
 *
 * Args:
 *   positions (Float32Array): three values a vertex.
 *
 * Returns:
 *   Uint32Array: one number a vertex.
 */
export function weld(positions: Float32Array): Uint32Array {
  const ids = new Map<string, number>(), out = new Uint32Array(positions.length / 3);
  for (let v = 0; v < out.length; v++) {
    const key = vertexAt(positions, v).join(" "), id = ids.get(key);
    out[v] = id === undefined ? ids.size : id;
    ids.set(key, held(out[v], v, out.length));
  }
  return out;
}

/**
 * The triangles left once each triangle wound against an earlier one still kept on the same three
 * welded corners is dropped with it: a triangle a b c pairs with a kept a c b, c b a or b a c, in that
 * order, the latest kept of them. A second triangle wound the same way as the first is kept, for
 * requireManifold to refuse.
 *
 * Args:
 *   indices (Uint32Array): three vertex indices a triangle.
 *   w (Uint32Array): each vertex's position number (weld).
 *
 * Returns:
 *   Uint32Array: the kept triangles' indices, in their order.
 */
export function dropBackToBack(indices: Uint32Array, w: Uint32Array): Uint32Array {
  const kept = new Map<string, number[]>(), dropped = new Set<number>();
  for (let t = 0; t < indices.length / 3; t++) {
    const c = cornersOf(indices, t).map(v => held(w[v], v, w.length)), a = held(c[0], 0, c.length), b = held(c[1], 1, c.length), d = held(c[2], 2, c.length);
    const against = [`${a} ${d} ${b}`, `${d} ${b} ${a}`, `${b} ${a} ${d}`].map(key => kept.get(key)).find(list => list !== undefined && list.length > 0);
    const partner = against?.pop(), mine = `${a} ${b} ${d}`, same = kept.get(mine);
    if (partner !== undefined) dropped.add(partner).add(t);
    else if (same === undefined) kept.set(mine, [t]);
    else same.push(t);
  }
  return Uint32Array.from([...indices].filter((_, k) => !dropped.has(Math.floor(k / 3))));
}

/** A triangle's three vertex indices. */
function cornersOf(indices: Uint32Array, t: number): readonly number[] {
  return [0, 1, 2].map(c => { const k = 3 * t + c; return held(indices[k], k, indices.length); });
}

/** Vertex v's position, its three values. */
function vertexAt(positions: Float32Array, v: number): readonly number[] {
  return [0, 1, 2].map(a => { const k = 3 * v + a; return held(positions[k], k, positions.length); });
}

/**
 * Whether two triangles cross: an edge of one passes strictly through the other's inside, its two ends
 * strictly on opposite sides of the other's plane. An end at one of the other's corners counts as on its
 * plane, so triangles meeting at a corner or along an edge do not cross by touching; two triangles in
 * one plane never cross here, which is why dropBackToBack takes the doubled faces first.
 *
 * Args:
 *   positions (Float32Array): three values a vertex.
 *   indices (Uint32Array): three vertex indices a triangle.
 *   w (Uint32Array): each vertex's position number (weld).
 *   t (number): one triangle.
 *   u (number): the other.
 *
 * Returns:
 *   boolean: whether they cross.
 *
 * Raises:
 *   Error: TRUNK_REPAIR when t and u are one triangle, which crosses nothing of its own.
 */
export function trianglesCross(positions: Float32Array, indices: Uint32Array, w: Uint32Array, t: number, u: number): boolean {
  if (t === u) throw new Error(`TRUNK_REPAIR: triangle ${t} is checked against itself`);
  const a = cornersOf(indices, t), b = cornersOf(indices, u);
  return edgeThrough(positions, w, a, b) || edgeThrough(positions, w, b, a);
}

function edgeThrough(positions: Float32Array, w: Uint32Array, a: readonly number[], b: readonly number[]): boolean {
  const pt = (v: number): readonly number[] => vertexAt(positions, v);
  const corner = (k: number): readonly number[] => pt(held(b[k], k, b.length)), b0 = corner(0);
  const n = cross(sub(corner(1), b0), sub(corner(2), b0)), welded = new Set(b.map(v => held(w[v], v, w.length)));
  const side = (v: number): number => (welded.has(held(w[v], v, w.length)) ? 0 : dot(n, sub(pt(v), b0)));
  return EDGES.some(([i, j]) => {
    const p = held(a[i], i, a.length), q = held(a[j], j, a.length), dp = side(p), dq = side(q);
    // strictly opposite sides: an end on the plane is no crossing
    if (!(dp < 0 ? dq > 0 : dp > 0 && dq < 0)) return false;
    const x = lerp(pt(p), pt(q), dp / (dp - dq));
    return EDGES.every(([k, m]) => dot(cross(sub(corner(m), corner(k)), sub(x, corner(k))), n) > 0);
  });
}

const sub = (p: readonly number[], q: readonly number[]): readonly number[] => p.map((v, k) => v - held(q[k], k, q.length));
const dot = (p: readonly number[], q: readonly number[]): number => p.reduce((s, v, k) => s + v * held(q[k], k, q.length), 0);
const lerp = (p: readonly number[], q: readonly number[], s: number): readonly number[] => p.map((v, k) => v + s * (held(q[k], k, q.length) - v));
const cross = (p: readonly number[], q: readonly number[]): readonly number[] =>
  [held(p[1], 1, p.length) * held(q[2], 2, q.length) - held(p[2], 2, p.length) * held(q[1], 1, q.length), held(p[2], 2, p.length) * held(q[0], 0, q.length) - held(p[0], 0, p.length) * held(q[2], 2, q.length), held(p[0], 0, p.length) * held(q[1], 1, q.length) - held(p[1], 1, p.length) * held(q[0], 0, q.length)];

/**
 * Every pair of triangles that cross (trianglesCross), found among the triangles sharing a cube of the
 * bark search's hash of the mesh (buildScan).
 *
 * Args:
 *   mesh (TrunkMesh): the trunk, in metres, its foot at the origin.
 *   w (Uint32Array): each vertex's position number (weld).
 *
 * Returns:
 *   number[][]: each pair [t, u] with t < u, in ascending order.
 */
export function crossings(mesh: TrunkMesh, w: Uint32Array): number[][] {
  // each triangle's crossing partners after it; an empty slot of the hash holds an empty run
  const table = buildScan("repair", mesh).hash, partners = new Map<number, Set<number>>();
  table.keys.forEach((_, s) => {
    // the hash lists each cube's triangles in ascending order, so t < u for every u after t
    const list = [...table.items.subarray(held(table.start[s], s, table.start.length), held(table.end[s], s, table.end.length))];
    list.forEach((t, p) => {
      for (const u of list.slice(p + 1)) {
        if (!trianglesCross(mesh.positions, mesh.indices, w, t, u)) continue;
        const after = partners.get(t);
        if (after === undefined) partners.set(t, new Set([u]));
        else after.add(u);
      }
    });
  });
  const ascending = (x: number, y: number): number => x - y;
  return [...partners].sort(([x], [y]) => ascending(x, y)).flatMap(([t, after]) => [...after].sort(ascending).map(u => [t, u]));
}

/**
 * The positions once each corner of the given pairs of triangles is moved to the mean of the corners it
 * shares an edge with, every move read from the positions before any, and every vertex at a moved
 * corner's position moved with it.
 *
 * Args:
 *   positions (Float32Array): three values a vertex.
 *   indices (Uint32Array): three vertex indices a triangle.
 *   w (Uint32Array): each vertex's position number (weld).
 *   pairs (readonly (readonly number[])[]): the pairs of triangles whose corners move (crossings).
 *
 * Returns:
 *   Float32Array: the new positions; the ones given are not changed.
 */
export function relax(positions: Float32Array, indices: Uint32Array, w: Uint32Array, pairs: readonly (readonly number[])[]): Float32Array {
  const moved = new Set(pairs.flat().flatMap(t => cornersOf(indices, t).map(v => held(w[v], v, w.length)))), ring = new Map<number, Set<number>>();
  // each position number's position, three values a number (a later vertex at it writes the same values)
  const spot: number[] = [];
  for (let v = 0; v < w.length; v++) for (let a = 0; a < 3; a++) { const k = 3 * v + a; spot[3 * held(w[v], v, w.length) + a] = held(positions[k], k, positions.length); }
  const link = (a: number, b: number): void => {
    if (!moved.has(a)) return;
    const r = ring.get(a);
    if (r === undefined) ring.set(a, new Set([b]));
    else r.add(b);
  };
  for (let t = 0; t < indices.length / 3; t++) {
    const c = cornersOf(indices, t).map(v => held(w[v], v, w.length));
    for (const [i, j] of EDGES) { link(held(c[i], i, c.length), held(c[j], j, c.length)); link(held(c[j], j, c.length), held(c[i], i, c.length)); }
  }
  const mean = new Map([...ring].map(([id, r]) => [id, [0, 1, 2].map(a => [...r].reduce((s, n) => { const k = 3 * n + a; return s + held(spot[k], k, spot.length); }, 0) / r.size)]));
  const out = Float32Array.from(positions);
  for (let v = 0; v < w.length; v++) {
    const m = mean.get(held(w[v], v, w.length));
    if (m !== undefined) out.set(m, 3 * v);
  }
  return out;
}

/**
 * Refuse a mesh that walks any edge between two welded corners the same way twice: in a shell wound
 * one way round, each edge is walked once each way, so a third triangle on an edge, or two triangles
 * on it wound alike, shows as one direction walked twice.
 *
 * Args:
 *   indices (Uint32Array): three vertex indices a triangle.
 *   w (Uint32Array): each vertex's position number (weld).
 *
 * Raises:
 *   Error: TRUNK_REPAIR naming the first edge walked twice, by its corners' position numbers.
 */
export function requireManifold(indices: Uint32Array, w: Uint32Array): void {
  const walked = new Set<string>();
  for (let t = 0; t < indices.length / 3; t++) {
    const c = cornersOf(indices, t).map(v => held(w[v], v, w.length));
    for (const [i, j] of EDGES) {
      const edge = `${held(c[i], i, c.length)} to ${held(c[j], j, c.length)}`;
      if (walked.has(edge)) throw new Error(`TRUNK_REPAIR: the edge from position ${edge} is walked twice`);
      walked.add(edge);
    }
  }
}

/**
 * A trunk with its doubled faces dropped and its folds relaxed, refused if it still crosses itself or
 * walks an edge twice.
 *
 * Args:
 *   mesh (TrunkMesh): the scan's trunk as the glTF gives it, in metres, its cut at y = 0.
 *
 * Returns:
 *   TrunkMesh: the trunk to ship, its normals and texture coordinates as given.
 *
 * Raises:
 *   Error: TRUNK_REPAIR when pairs still cross after RELAX_PASSES passes of relax, naming how many and
 *     the first, or from requireManifold.
 */
export function repairTrunk(mesh: TrunkMesh): TrunkMesh {
  const w = weld(mesh.positions), indices = dropBackToBack(mesh.indices, w);
  let out = { positions: mesh.positions, normals: mesh.normals, uvs: mesh.uvs, indices }, pairs = crossings(out, w);
  for (let pass = 0; pairs.length > 0; pass++) {
    if (pass === RELAX_PASSES) {
      const first = held(pairs[0], 0, pairs.length);
      throw new Error(`TRUNK_REPAIR: ${pairs.length} pairs of triangles still cross after ${RELAX_PASSES} passes, the first ${held(first[0], 0, first.length)} and ${held(first[1], 1, first.length)}`);
    }
    out = { ...out, positions: relax(out.positions, indices, w, pairs) };
    pairs = crossings(out, w);
  }
  requireManifold(indices, w);
  return out;
}
