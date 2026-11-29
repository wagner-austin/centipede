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
import { held } from "./util.js";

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
  let o = HEADER;
  const floats = (count: number): Float32Array => {
    const a = new Float32Array(count);
    for (let k = 0; k < count; k++) { a[k] = view.getFloat32(o, true); o += 4; }
    return a;
  };
  const positions = floats(n * 3), normals = floats(n * 3), uvs = floats(n * 2), indices = new Uint32Array(m);
  for (let k = 0; k < m; k++) { indices[k] = view.getUint32(o, true); o += 4; }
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
  // a plain loop: Uint8Array.from with a mapping function costs a call a byte, a fifth of a second here.
  // It runs to the length and no further: a typed array drops a write past its end without a word
  for (let k = 0; k !== text.length; k++) bytes[k] = text.charCodeAt(k);
  return bytes;
}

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

function requireShape(mesh: TrunkMesh, n: number, m: number): void {
  if (!Number.isInteger(n) || mesh.normals.length !== n * 3 || mesh.uvs.length !== n * 2) {
    throw new Error(`TRUNK_SHAPE: ${mesh.positions.length} position, ${mesh.normals.length} normal and ${mesh.uvs.length} uv values are not one vertex count`);
  }
  if (m % 3 !== 0) throw new Error(`TRUNK_SHAPE: ${m} indices are not whole triangles`);
  for (const i of mesh.indices) if (i >= n) throw new Error(`TRUNK_SHAPE: index ${i} names no vertex of ${n}`);
}
