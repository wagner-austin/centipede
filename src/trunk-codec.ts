/**
 * Zero-Three.js binary codec and canonical metadata for scanned tree trunks (TRNK format).
 * Imported by both the off-main-thread scan worker and src/tree-scan.ts so the worker bundle stays
 * free of Three.js.
 */

import { held } from "./held.js";

/** Each scan's soil line, metres above its cut: where the ground baked into its foot gives way to bark. */
export const SOIL_LINE = {
  island_tree_01: 0.05,
  island_tree_02: 0.06,
  island_tree_03: 0.03,
  quiver_tree_01: 0.05,
} as const;

/**
 * How far under its soil line a scan's bark is kept, in metres: >= 0.68 units at the smaller sapling
 * scale so every trunk's cut floor lies below the lowest drawn terrain everywhere in the world.
 */
export const BURIED = 0.02;

/**
 * Ordered scan IDs shipped by the game: the start grove pairs three distinct species
 * (island_tree_01, quiver_tree_01, island_tree_03) and neighboring groves mix all four.
 */
export const TREE_SCAN_IDS = [
  "island_tree_01",
  "quiver_tree_01",
  "island_tree_03",
  "island_tree_02",
] as const;

/** A trunk mesh, in the scan's metres. */
export interface TrunkMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

const MAGIC = [0x54, 0x52, 0x4e, 0x4b] as const;
const HEADER = 12;

/**
 * The binary for a trunk mesh.
 *
 * Args:
 *   mesh (TrunkMesh): positions, normals and texture coordinates for the same vertices, and whole
 *     triangles of indices into them.
 *
 * Returns:
 *   Uint8Array: the bytes.
 *
 * Raises:
 *   Error: TRUNK_SHAPE when the arrays disagree on the vertex count, the indices are not whole
 *     triangles, or an index names no vertex.
 */
export function encodeTrunk(mesh: TrunkMesh): Uint8Array {
  const n = mesh.positions.length / 3, m = mesh.indices.length;
  requireShape(mesh, n, m);
  const out = new Uint8Array(HEADER + n * 32 + m * 4), view = new DataView(out.buffer);
  out.set(MAGIC, 0);
  view.setUint32(4, n, true);
  view.setUint32(8, m, true);
  let o = HEADER;
  for (const list of [mesh.positions, mesh.normals, mesh.uvs]) for (const v of list) { view.setFloat32(o, v, true); o += 4; }
  for (const i of mesh.indices) { view.setUint32(o, i, true); o += 4; }
  return out;
}

/**
 * The trunk mesh a binary holds.
 *
 * Args:
 *   bytes (Uint8Array): what encodeTrunk wrote.
 *
 * Returns:
 *   TrunkMesh: its arrays.
 *
 * Raises:
 *   Error: TRUNK_MAGIC when it does not open "TRNK"; TRUNK_LENGTH when its length is not what its
 *     counts say; TRUNK_SHAPE when its indices are not whole triangles or name no vertex.
 */
export function decodeTrunk(bytes: Uint8Array): TrunkMesh {
  if (bytes.length < HEADER || MAGIC.some((b, k) => bytes[k] !== b)) throw new Error("TRUNK_MAGIC: the bytes are not a trunk mesh");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = view.getUint32(4, true), m = view.getUint32(8, true), want = HEADER + n * 32 + m * 4;
  if (bytes.length !== want) throw new Error(`TRUNK_LENGTH: ${n} vertices and ${m} indices take ${want} bytes, not ${bytes.length}`);
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), uvs = new Float32Array(n * 2), indices = new Uint32Array(m);
  let o = HEADER;
  for (let k = 0; k < n * 3; k++, o += 4) positions[k] = view.getFloat32(o, true);
  for (let k = 0; k < n * 3; k++, o += 4) normals[k] = view.getFloat32(o, true);
  for (let k = 0; k < n * 2; k++, o += 4) uvs[k] = view.getFloat32(o, true);
  for (let k = 0; k < m; k++, o += 4) indices[k] = view.getUint32(o, true);
  const mesh = { positions, normals, uvs, indices };
  requireShape(mesh, n, m);
  return mesh;
}

/**
 * Decode a base64 data URL (as Vite's ?inline import gives a binary asset).
 *
 * Args:
 *   url (string): "data:<type>;base64,<data>".
 *
 * Returns:
 *   Uint8Array: the bytes.
 *
 * Raises:
 *   Error: TRUNK_DATA_URL when it is not a base64 data URL.
 */
export function dataUrlBytes(url: string): Uint8Array {
  const data = /^data:[^;,]*;base64,(.*)$/.exec(url)?.[1];
  if (data === undefined) throw new Error("TRUNK_DATA_URL: not a base64 data URL");
  const text = atob(data), bytes = new Uint8Array(text.length);
  for (let k = 0; k !== text.length; k++) bytes[k] = text.charCodeAt(k);
  return bytes;
}

function requireShape(mesh: TrunkMesh, n: number, m: number): void {
  if (!Number.isInteger(n) || mesh.normals.length !== n * 3 || mesh.uvs.length !== n * 2) {
    throw new Error(`TRUNK_SHAPE: ${mesh.positions.length} position, ${mesh.normals.length} normal and ${mesh.uvs.length} uv values are not one vertex count`);
  }
  if (m % 3 !== 0) throw new Error(`TRUNK_SHAPE: ${m} indices are not whole triangles`);
  for (let k = 0; k < m; k++) {
    const i = held(mesh.indices[k], k, m);
    if (i >= n) throw new Error(`TRUNK_SHAPE: index ${i} names no vertex of ${n}`);
  }
}
