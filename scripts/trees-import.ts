/**
 * Import the scanned trees (docs/plans/trees.md, revision 4): download each source file listed in
 * tree-scans.ts, refuse any whose md5 is not the one pinned, take the trunk mesh out of the glTF and
 * its binary buffer, and write what the game ships:
 *
 * - src/assets/trees/<id>.trunk.bin, the trunk in tree-scan.ts's binary (the game decodes it when it builds),
 *   once trunk-repair.ts has dropped its doubled faces and relaxed its folds;
 * - public/trees/{1024,2048}/<id>_{diff,nor,arm}.ktx2, GPU-compressed atlases with baked mipmaps;
 * - the shared detail bark's colour and normal maps in those same size tiers;
 * - src/assets/trees/lock.json, every source md5 and every written file's sha256, written last.
 *
 * Source and output hashes pin provenance. KTX-Software 4.4.2 is required on PATH when importing;
 * encoder output is reproducible on the same platform and version (not across architectures).
 * `make trees-import` runs it on TREE_SCANS and BARK_DETAIL; ordinary builds use committed assets.
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { BURIED, closeCut, encodeTrunk, standInSoil, type TrunkMesh } from "../src/tree-scan.js";
import type { BarkDetailSource, SourceFile, TreeScanSource } from "./tree-scans.js";
import { repairTrunk } from "./trunk-repair.js";
import { encodeTexture, TEXTURE_SIZES, TEXTURE_KINDS } from "./tree-textures.js";

/** Where the stood, cut-closed trunk binaries, textures, and provenance lock go. */
export const TRUNK_DIR = "public/trees/trunks";
export const TEXTURE_DIR = "public/trees";
export const LOCK_DIR = "src/assets/trees";

/** One glTF accessor, as far as the trunk needs it. */
interface Accessor { readonly bufferView: number; readonly byteOffset: number; readonly componentType: number; readonly count: number; readonly type: string }
interface BufferView { readonly byteOffset: number; readonly byteLength: number }
interface Primitive { readonly material: number; readonly position: number; readonly normal: number; readonly uv: number; readonly indices: number }
interface Gltf { readonly accessors: readonly Accessor[]; readonly bufferViews: readonly BufferView[]; readonly materials: readonly string[]; readonly primitives: readonly Primitive[] }

const FLOAT = 5126, UINT32 = 5125, UINT16 = 5123;
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3 } as const;

/**
 * GET a URL's bytes.
 *
 * Args:
 *   url (string): the file.
 *
 * Returns:
 *   Promise<Uint8Array>: its body.
 *
 * Raises:
 *   Error: TREE_FETCH naming the URL and status for any answer but 200; the network's own error
 *     when there is no answer.
 */
export async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (res.status !== 200) throw new Error(`TREE_FETCH: ${url} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

const digest = (algorithm: string, bytes: Uint8Array): string => createHash(algorithm).update(bytes).digest("hex");

async function download(get: (url: string) => Promise<Uint8Array>, file: SourceFile): Promise<Uint8Array> {
  const bytes = await get(file.url), md5 = digest("md5", bytes);
  if (md5 !== file.md5) throw new Error(`TREE_SOURCE_DIGEST: ${file.url} has md5 ${md5}, pinned ${file.md5}`);
  return bytes;
}

function requireObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`TREE_GLTF: ${field} is not an object`);
  return Object.fromEntries(Object.entries(value));
}

function requireList(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`TREE_GLTF: ${field} is not a list`);
  return value.map((v: unknown) => v);
}

function requireInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`TREE_GLTF: ${field} is not a whole number`);
  return value;
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`TREE_GLTF: ${field} is not text`);
  return value;
}

/**
 * The parts of a glTF's JSON the trunk needs, validated.
 *
 * Args:
 *   text (string): the .gltf file.
 *
 * Returns:
 *   Gltf: its accessors, buffer views, material names and every mesh primitive.
 *
 * Raises:
 *   Error: TREE_GLTF naming the first field that is missing or of the wrong kind.
 */
export function decodeGltf(text: string): Gltf {
  const root = requireObject(JSON.parse(text), "gltf");
  const accessors = requireList(root["accessors"], "accessors").map((a, k) => {
    const o = requireObject(a, `accessors[${k}]`);
    return { bufferView: requireInt(o["bufferView"], `accessors[${k}].bufferView`), byteOffset: o["byteOffset"] === undefined ? 0 : requireInt(o["byteOffset"], `accessors[${k}].byteOffset`),
      componentType: requireInt(o["componentType"], `accessors[${k}].componentType`), count: requireInt(o["count"], `accessors[${k}].count`), type: requireText(o["type"], `accessors[${k}].type`) };
  });
  const bufferViews = requireList(root["bufferViews"], "bufferViews").map((v, k) => {
    const o = requireObject(v, `bufferViews[${k}]`);
    return { byteOffset: o["byteOffset"] === undefined ? 0 : requireInt(o["byteOffset"], `bufferViews[${k}].byteOffset`), byteLength: requireInt(o["byteLength"], `bufferViews[${k}].byteLength`) };
  });
  const materials = requireList(root["materials"], "materials").map((m, k) => requireText(requireObject(m, `materials[${k}]`)["name"], `materials[${k}].name`));
  const primitives = requireList(root["meshes"], "meshes").flatMap((m, k) => requireList(requireObject(m, `meshes[${k}]`)["primitives"], `meshes[${k}].primitives`).map((p, q) => {
    const o = requireObject(p, `meshes[${k}].primitives[${q}]`), attrs = requireObject(o["attributes"], `meshes[${k}].primitives[${q}].attributes`);
    const f = `meshes[${k}].primitives[${q}]`;
    return { material: requireInt(o["material"], `${f}.material`), position: requireInt(attrs["POSITION"], `${f}.POSITION`), normal: requireInt(attrs["NORMAL"], `${f}.NORMAL`),
      uv: requireInt(attrs["TEXCOORD_0"], `${f}.TEXCOORD_0`), indices: requireInt(o["indices"], `${f}.indices`) };
  }));
  return { accessors, bufferViews, materials, primitives };
}

/** An accessor's values from the binary buffer, as numbers. */
function read(g: Gltf, bin: Uint8Array, index: number, type: keyof typeof WIDTH, components: readonly number[]): number[] {
  const a = g.accessors[index];
  if (a === undefined) throw new Error(`TREE_GLTF: no accessor ${index}`);
  if (a.type !== type || !components.includes(a.componentType)) throw new Error(`TREE_GLTF: accessor ${index} is ${a.type} of ${a.componentType}, not ${type}`);
  const v = g.bufferViews[a.bufferView];
  if (v === undefined) throw new Error(`TREE_GLTF: accessor ${index} names no buffer view ${a.bufferView}`);
  const width = WIDTH[type], size = a.componentType === UINT16 ? 2 : 4;
  const start = v.byteOffset + a.byteOffset, n = a.count * width;
  if (start + n * size > v.byteOffset + v.byteLength || v.byteOffset + v.byteLength > bin.length) throw new Error(`TREE_GLTF: accessor ${index} runs past its buffer`);
  const view = new DataView(bin.buffer, bin.byteOffset + start, n * size), out: number[] = [];
  for (let k = 0; k < n; k++) {
    out.push(a.componentType === FLOAT ? view.getFloat32(k * 4, true) : a.componentType === UINT32 ? view.getUint32(k * 4, true) : view.getUint16(k * 2, true));
  }
  return out;
}

/**
 * The trunk mesh of a glTF: the one primitive drawn in the material named `material`.
 *
 * Args:
 *   g (Gltf): the decoded glTF.
 *   bin (Uint8Array): its binary buffer.
 *   material (string): the trunk's material name.
 *
 * Returns:
 *   TrunkMesh: the primitive's positions, normals, texture coordinates and indices.
 *
 * Raises:
 *   Error: TREE_TRUNK when no primitive, or more than one, uses that material; TREE_GLTF for an
 *     accessor of the wrong kind or past its buffer.
 */
export function trunkOf(g: Gltf, bin: Uint8Array, material: string): TrunkMesh {
  const found = g.primitives.filter(p => g.materials[p.material] === material);
  const p = found[0];
  if (p === undefined || found.length !== 1) throw new Error(`TREE_TRUNK: ${found.length} primitives use material ${material}`);
  return {
    positions: Float32Array.from(read(g, bin, p.position, "VEC3", [FLOAT])),
    normals: Float32Array.from(read(g, bin, p.normal, "VEC3", [FLOAT])),
    uvs: Float32Array.from(read(g, bin, p.uv, "VEC2", [FLOAT])),
    indices: Uint32Array.from(read(g, bin, p.indices, "SCALAR", [UINT32, UINT16])),
  };
}

/**
 * Import every scan: download, check, convert and write, then the lock.
 *
 * Args:
 *   root (string): the repository.
 *   scans (readonly TreeScanSource[]): what to import (TREE_SCANS for the game).
 *   detail (BarkDetailSource): the tiling bark (BARK_DETAIL for the game).
 *   get ((url: string) => Promise<Uint8Array>): how a file is fetched (fetchBytes).
 *
 * Returns:
 *   Promise<Record<string, string>>: each written file's path from root and its sha256.
 *
 * Raises:
 *   Error: TREE_FETCH, TREE_SOURCE_DIGEST, TREE_GLTF, TREE_TRUNK or TRUNK_REPAIR from the step that failed, before
 *     the lock is written.
 */
export async function importTrees(root: string, scans: readonly TreeScanSource[], detail: BarkDetailSource, get: (url: string) => Promise<Uint8Array>, encode: typeof encodeTexture): Promise<Record<string, string>> {
  const written: Record<string, string> = {}, sources: Record<string, Record<string, string>> = {};
  const put = async (rel: string, bytes: Uint8Array): Promise<void> => {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), bytes);
    written[rel] = digest("sha256", bytes);
  };
  const texture = async (id: string, kind: typeof TEXTURE_KINDS[number], file: SourceFile): Promise<void> => {
    const bytes = await download(get, file);
    for (const size of TEXTURE_SIZES) await put(`${TEXTURE_DIR}/${size}/${id}_${kind}.ktx2`, await encode(bytes, kind, size));
  };
  for (const s of scans) {
    const gltf = await download(get, s.gltf), bin = await download(get, s.bin);
    const repaired = repairTrunk(trunkOf(decodeGltf(new TextDecoder().decode(gltf)), bin, s.trunkMaterial));
    const stoodClosed = closeCut(standInSoil(repaired, s.soilLine, BURIED), BURIED);
    await put(`${TRUNK_DIR}/${s.id}.trunk.bin`, encodeTrunk(stoodClosed));
    for (const [name, file] of [["diff", s.diffuse], ["nor", s.normal], ["arm", s.arm]] as const) await texture(s.id, name, file);
    sources[s.id] = { gltf: s.gltf.md5, bin: s.bin.md5, diffuse: s.diffuse.md5, normal: s.normal.md5, arm: s.arm.md5 };
  }
  for (const [name, file] of [["diff", detail.diffuse], ["nor", detail.normal]] as const) await texture(detail.id, name, file);
  sources[detail.id] = { diffuse: detail.diffuse.md5, normal: detail.normal.md5 };
  const lock = `${JSON.stringify({ sources, written }, null, 2)}\n`;
  await mkdir(join(root, LOCK_DIR), { recursive: true });
  await writeFile(join(root, LOCK_DIR, "lock.json"), lock);
  return written;
}

/**
 * The script's entry: import the scans with real downloads.
 *
 * Args:
 *   root (string): the repository.
 *   scans (readonly TreeScanSource[]): TREE_SCANS from the Makefile.
 *   detail (BarkDetailSource): BARK_DETAIL from the Makefile.
 *
 * Returns:
 *   Promise<number>: 0 once every file and the lock are written.
 */
export async function main(root: string, scans: readonly TreeScanSource[], detail: BarkDetailSource, encode: typeof encodeTexture = encodeTexture): Promise<number> {
  await importTrees(root, scans, detail, fetchBytes, encode);
  return 0;
}
