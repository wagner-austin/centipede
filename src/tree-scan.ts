/**
 * A scanned tree's trunk mesh as the game ships it (docs/plans/trees.md, revision 4): positions in the
 * scan's own metres, normals, texture coordinates and triangle indices, in one plain binary that
 * scripts/trees-import.ts writes from the Poly Haven download and the game decodes when it builds, so
 * the trunk the centipede touches exists from the first frame.
 *
 * The binary: the four bytes "TRNK", the vertex count and the index count as little-endian unsigned
 * 32-bit integers, then the positions (3 floats a vertex), the normals (3), the texture coordinates (2)
 * as little-endian 32-bit floats, then the indices as little-endian unsigned 32-bit integers.
 */
import * as THREE from "three";
import { held } from "./held.js";
import {
  BURIED, SOIL_LINE, TREE_SCAN_IDS, dataUrlBytes, decodeTrunk, encodeTrunk, type TrunkMesh,
} from "./trunk-codec.js";

export { BURIED, SOIL_LINE, TREE_SCAN_IDS, dataUrlBytes, decodeTrunk, encodeTrunk, type TrunkMesh };

/**
 * A trunk stood in the soil to its soil line: lowered so the line is at y = 0, with every triangle
 * wholly more than `buried` under it, and every vertex only those held, left out. A scan is cut off
 * where its ground was; that cut, and the ground the photographs baked into it, belong under the
 * game's soil, and the bark kept a little way under the line stays under the soil wherever the soil
 * dips round the trunk.
 *
 * Args:
 *   mesh (TrunkMesh): the scan's trunk, in metres, its cut at y = 0.
 *   soil (number): the soil line, metres above the cut.
 *   buried (number): how far under the line, in metres, bark is kept.
 *
 * Returns:
 *   TrunkMesh: the trunk from just under its soil line up, the vertices kept in their order.
 */
export function standInSoil(mesh: TrunkMesh, soil: number, buried: number): TrunkMesh {
  const p = mesh.positions, ix = mesh.indices, kept: number[] = [];
  const corner = (k: number): number => held(ix[k], k, ix.length);
  const height = (v: number): number => { const k = v * 3 + 1; return held(p[k], k, p.length); };
  for (let t = 0; t < ix.length; t += 3) {
    const a = corner(t), b = corner(t + 1), c = corner(t + 2);
    if (Math.max(height(a), height(b), height(c)) > soil - buried) kept.push(a, b, c);
  }
  // each kept vertex's new index, at its old one (a dropped vertex's entry is never read)
  const used = [...new Set(kept)].sort((a, b) => a - b), renumber: number[] = [];
  used.forEach((v, k) => { renumber[v] = k; });
  const pick = (src: Float32Array, width: number, shift: (a: number, x: number) => number): Float32Array =>
    Float32Array.from({ length: used.length * width }, (_, q) => {
      const slot = Math.floor(q / width), a = q % width, k = held(used[slot], slot, used.length) * width + a;
      return shift(a, held(src[k], k, src.length));
    });
  return {
    positions: pick(p, 3, (a, x) => (a === 1 ? x - soil : x)),
    normals: pick(mesh.normals, 3, (_, x) => x),
    uvs: pick(mesh.uvs, 2, (_, x) => x),
    indices: Uint32Array.from(kept, v => held(renumber[v], v, renumber.length)),
  };
}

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

/** Vertex v's position, its three values. */
export function vertexAt(positions: Float32Array, v: number): readonly number[] {
  return [0, 1, 2].map(a => { const k = 3 * v + a; return held(positions[k], k, positions.length); });
}

/**
 * The loops of a trunk's cut, each as its floor walks it: the edges a triangle walks that none walks
 * back, by welded position, each loop its corners in turn, the floor going from each edge's end to
 * its start. A corner where two edges of the cut start would make the walk ambiguous; every corner
 * has as many edges of the cut ending at it as starting, so each walk comes back to where it began.
 */
function cutLoops(ix: Uint32Array, w: Uint32Array): number[][] {
  // an edge from position a to position b by the one number a n + b, n the positions' count
  const n = w.reduce((most, id) => Math.max(most, id + 1), 0), walked = new Set<number>();
  // corner c of triangle t's vertex, and a vertex's welded position
  const corner = (t: number, c: number): number => { const k = t + (c % 3); return held(ix[k], k, ix.length); };
  const welded = (v: number): number => held(w[v], v, w.length);
  for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) walked.add(welded(corner(t, k)) * n + welded(corner(t, k + 1)));
  // each edge of the cut, a to b, kept at b's position: the floor goes on from there to a
  const back = new Map<number, readonly [number, number]>();
  for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = corner(t, k), b = corner(t, k + 1), wb = welded(b);
    if (walked.has(wb * n + welded(a))) continue;
    if (back.has(wb)) throw new Error(`TRUNK_CUT_BRANCHED: two edges of the cut end at position ${String(wb)}`);
    back.set(wb, [b, a]);
  }
  const loops: number[][] = [];
  for (const first of back.keys()) {
    const loop: number[] = [];
    for (let id = first, e = back.get(id); e !== undefined; e = back.get(id)) {
      back.delete(id);
      loop.push(e[0]);
      id = welded(e[1]);
    }
    loops.push(loop);
  }
  return loops;
}

/**
 * A stood trunk with its cut closed under the soil, so the shell encloses its wood and a ray crossing
 * it counts its way in and out (board task 389b1076). Each loop of the cut gets a skirt straight down
 * from every corner on it to a copy of that corner `depth` under the trunk's lowest corner, and a floor
 * across the copies, triangulated in plan by three.js's earcut, which winds every triangle so it faces
 * down. A copy keeps its corner's normal and texture coordinates. The floor is under every corner the
 * trunk has, so it meets no bark, and the skirt stands under the cut. A loop the floor would face up
 * from runs clockwise seen from above: the shell is inside out, or open at its top, and is refused.
 *
 * Args:
 *   mesh (TrunkMesh): a trunk stood in the soil (standInSoil), one shell wound outward but for its cut.
 *   depth (number): how far under the trunk's lowest corner the floor lies, in metres, more than 0.
 *
 * Returns:
 *   TrunkMesh: the trunk's vertices and triangles as they were, then each loop's copies in its turn,
 *     its skirt and its floor.
 *
 * Raises:
 *   Error: TRUNK_CUT_BRANCHED where two edges of the cut end at one position; TRUNK_CUT_UPWARD for a
 *     loop running clockwise, or not round at all, seen from above; TRUNK_CUT_UNTRIANGULATED for a loop
 *     whose floor triangles do not cover its plan area once, as where it crosses itself in plan.
 */
export function closeCut(mesh: TrunkMesh, depth: number): TrunkMesh {
  const p = mesh.positions, n = p.length / 3, loops = cutLoops(mesh.indices, weld(p));
  let lowest = Infinity;
  // value a of vertex v in a list of `width` values a vertex
  const value = (src: Float32Array, width: number, v: number, a: number): number => { const k = width * v + a; return held(src[k], k, src.length); };
  for (let v = 0; v < n; v++) lowest = Math.min(lowest, value(p, 3, v, 1));
  const floorY = lowest - depth, copied: number[] = [], added: number[] = [];
  for (const loop of loops) {
    const plan = loop.map(v => new THREE.Vector2(value(p, 3, v, 0), value(p, 3, v, 2))), area = THREE.ShapeUtils.area(plan);
    const start = held(loop[0], 0, loop.length);
    if (!(area > 0)) throw new Error(`TRUNK_CUT_UPWARD: the cut's loop of ${String(loop.length)} corners from vertex ${String(start)} runs clockwise seen from above (plan area ${String(area)})`);
    const first = n + copied.length, low = (q: number): number => first + (q % loop.length);
    loop.forEach((v, q) => {
      copied.push(v);
      // the floor goes from this corner to the next: the skirt walks the same way, down and back
      const next = (q + 1) % loop.length;
      added.push(v, held(loop[next], next, loop.length), low(q + 1), v, low(q + 1), low(q));
    });
    let covered = 0;
    for (const tri of THREE.ShapeUtils.triangulateShape(plan, [])) {
      covered += THREE.ShapeUtils.area(tri.map(c => held(plan[c], c, plan.length)));
      added.push(...tri.map(low));
    }
    if (Math.abs(covered - area) > 1e-9 * area) throw new Error(`TRUNK_CUT_UNTRIANGULATED: the floor under the cut's loop from vertex ${String(start)} covers ${String(covered)} of its plan area ${String(area)}`);
  }
  const grow = (src: Float32Array, width: number, of: (v: number, a: number) => number): Float32Array => {
    const out = new Float32Array(src.length + copied.length * width);
    out.set(src);
    copied.forEach((v, q) => { for (let a = 0; a < width; a++) out[(n + q) * width + a] = of(v, a); });
    return out;
  };
  const indices = new Uint32Array(mesh.indices.length + added.length);
  indices.set(mesh.indices);
  indices.set(added, mesh.indices.length);
  return {
    positions: grow(p, 3, (v, a) => (a === 1 ? floorY : value(p, 3, v, a))),
    normals: grow(mesh.normals, 3, (v, a) => value(mesh.normals, 3, v, a)),
    uvs: grow(mesh.uvs, 2, (v, a) => value(mesh.uvs, 2, v, a)),
    indices,
  };
}
