/**
 * A tree's drawn meshes, cut from its authoritative shape (tree-shape.ts): the scanned trunk's own
 * triangles, stood at the tree's scale and turn, so what is drawn is exactly what the contact queries
 * answer from.
 *
 * The tree is cut into parts for frustum culling (docs/plans/trees.md, "Mesh and draw budgets"). Each
 * triangle goes to the part its centroid falls in: below TRUNK_LOW_TOP, the bark the camera is among,
 * TRUNK_LOW_SECTORS sectors round the foot; above it, TRUNK_HIGH_SECTORS sectors by bands of
 * TRUNK_HIGH_BAND and rings of LIMB_RING outward, so a limb reaching far out is cut along its length.
 * The sizes keep a scanned tree to at most 30 parts (12 at the world's sapling scale), so several
 * trees in full view stay inside the plan's 60 tree draw calls a frame before any is culled. A part keeps the
 * scan's own vertices, normals and texture coordinates, so seams light and texture the same.
 */
import * as THREE from "three";
import { fromScan, type TreeShape } from "./tree-shape.js";
import { held } from "./util.js";

export const TRUNK_LOW_TOP = 96;
export const TRUNK_LOW_SECTORS = 8;
export const TRUNK_HIGH_SECTORS = 4;
export const TRUNK_HIGH_BAND = 500;
export const LIMB_RING = 800;

/** Which part of a tree a mesh is. */
export enum PartKind { TrunkLow = "trunk-low", TrunkHigh = "trunk-high" }

/** A part not yet built: what it is, which solid it belongs to, and how to build its geometry. */
export interface PartPlan {
  readonly kind: PartKind;
  /** The solid it is a piece of: the trunk, one closed scan. */
  readonly component: string;
  readonly name: string;
  build(): THREE.BufferGeometry;
}

/** Scratch for fromScan, written before each read. */
const _p = new THREE.Vector3();

/** Value a of vertex v in a list of `width` values a vertex (three for a position or normal, two for a texture coordinate). */
function valueOf(list: Float32Array, width: number, v: number, a: number): number {
  const k = v * width + a;
  return held(list[k], k, list.length);
}

/** Vertex index c of triangle t. */
function cornerOf(indices: Uint32Array, t: number, c: number): number {
  const k = t * 3 + c;
  return held(indices[k], k, indices.length);
}

/** Which part a point (units from the foot) falls in. */
function partOf(x: number, y: number, z: number): { kind: PartKind; key: string } {
  const theta = Math.atan2(z, x) + Math.PI;
  if (y < TRUNK_LOW_TOP) {
    const k = Math.min(TRUNK_LOW_SECTORS - 1, Math.floor((theta / (2 * Math.PI)) * TRUNK_LOW_SECTORS));
    return { kind: PartKind.TrunkLow, key: `trunk-low:${k}` };
  }
  const b = Math.floor((y - TRUNK_LOW_TOP) / TRUNK_HIGH_BAND), k = Math.min(TRUNK_HIGH_SECTORS - 1, Math.floor((theta / (2 * Math.PI)) * TRUNK_HIGH_SECTORS));
  return { kind: PartKind.TrunkHigh, key: `trunk-high:${b}:${k}:${Math.floor(Math.hypot(x, z) / LIMB_RING)}` };
}

/**
 * The parts of a tree, each with its triangles' vertices stood at the tree's scale and turn, in
 * units from its foot.
 *
 * Args:
 *   shape (TreeShape): the tree.
 *   prefix (string): the tree's name, which each part's name starts with.
 *
 * Returns:
 *   PartPlan[]: the parts, the low ones first, each kind in the order its first triangle comes in the
 *   scan, each built when asked.
 */
export function treeParts(shape: TreeShape, prefix: string): PartPlan[] {
  const m = shape.scan.mesh, p = m.positions, ix = m.indices;
  if (shape.scan.id.startsWith("boulder_")) {
    const all = Array.from({ length: ix.length / 3 }, (_, t) => t);
    return [{ kind: PartKind.TrunkLow, component: "boulder", name: `${prefix}:boulder`, build: () => partGeometry(shape, all) }];
  }
  const bins = new Map<string, { kind: PartKind; tris: number[] }>();
  for (let t = 0; t < ix.length / 3; t++) {
    let cu = 0, cy = 0, cv = 0;
    for (let c = 0; c < 3; c++) {
      const v = cornerOf(ix, t, c);
      cu += valueOf(p, 3, v, 0); cy += valueOf(p, 3, v, 1); cv += valueOf(p, 3, v, 2);
    }
    fromScan(shape, cu / 3, cy / 3, cv / 3, _p);
    const { kind, key } = partOf(_p.x, _p.y, _p.z), bin = bins.get(key);
    if (bin) bin.tris.push(t); else bins.set(key, { kind, tris: [t] });
  }
  const plan = ([key, bin]: [string, { kind: PartKind; tris: number[] }]): PartPlan =>
    ({ kind: bin.kind, component: "trunk", name: `${prefix}:${key}`, build: () => partGeometry(shape, bin.tris) });
  const all = [...bins].map(plan);
  return [...all.filter(q => q.kind === PartKind.TrunkLow), ...all.filter(q => q.kind === PartKind.TrunkHigh)];
}

/** One part's geometry: its triangles' own vertices, re-indexed, at the tree's scale and turn. */
function partGeometry(shape: TreeShape, tris: readonly number[]): THREE.BufferGeometry {
  const m = shape.scan.mesh, remap = new Map<number, number>(), pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const t of tris) for (let c = 0; c < 3; c++) {
    const v = cornerOf(m.indices, t, c), seen = remap.get(v);
    if (seen !== undefined) { idx.push(seen); continue; }
    remap.set(v, pos.length / 3);
    idx.push(pos.length / 3);
    fromScan(shape, valueOf(m.positions, 3, v, 0), valueOf(m.positions, 3, v, 1), valueOf(m.positions, 3, v, 2), _p);
    pos.push(_p.x, _p.y, _p.z);
    // a turn about y and a uniform scale: the normal turns with the tree
    const nu = valueOf(m.normals, 3, v, 0), ny = valueOf(m.normals, 3, v, 1), nv = valueOf(m.normals, 3, v, 2);
    nrm.push(shape.cos * nu - shape.sin * nv, ny, shape.sin * nu + shape.cos * nv);
    uv.push(valueOf(m.uvs, 2, v, 0), valueOf(m.uvs, 2, v, 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
