/**
 * The tree import (scripts/trees-import.ts) against a real HTTP server on the loopback serving a small
 * glTF built here: a closed tetrahedron in the trunk's material, read through every accessor kind the
 * import takes, refused field by field where the glTF is malformed, refused by its md5 when the bytes
 * are not the pinned ones, and by the server's answer or its absence when there is nothing to fetch.
 * Then the files the game ships against the lock the import wrote for them, and the lock's sources
 * against the md5s scripts/tree-scans.ts pins.
 */
import { createHash } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { LOCK_DIR, TEXTURE_DIR, TRUNK_DIR, decodeGltf, fetchBytes, importTrees, main, trunkOf } from "../../scripts/trees-import.js";
import { BARK_DETAIL, TREE_SCANS, type BarkDetailSource, type TreeScanSource } from "../../scripts/tree-scans.js";
import { decodeTrunk } from "../../src/tree-scan.js";
import { held } from "../../src/util.js";
import { TEXTURE_SIZES } from "../../scripts/tree-textures.js";

const hex = (algorithm: string, bytes: Uint8Array): string => createHash(algorithm).update(bytes).digest("hex");
const keepFixtureBytes = async (bytes: Uint8Array): Promise<Uint8Array> => bytes;

// a closed tetrahedron wound outward, its normals and texture coordinates values a float holds exactly
const POSITIONS = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], NORMALS = [0, 0, -1, 1, 0, 0, 0, 1, 0, 0.5, 0.5, 0.5], UVS = [0, 0, 1, 0, 0, 1, 1, 1];
const INDICES = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3];
const TETRA = { positions: Float32Array.from(POSITIONS), normals: Float32Array.from(NORMALS), uvs: Float32Array.from(UVS), indices: Uint32Array.from(INDICES) };

/** The binary buffer: positions at 0, normals at 48, uvs at 96, the indices as uint16 at 128 and as uint32 at 152. */
function buffer(): Uint8Array {
  const bytes = new Uint8Array(200), view = new DataView(bytes.buffer);
  [...POSITIONS, ...NORMALS, ...UVS].forEach((v, k) => { view.setFloat32(4 * k, v, true); });
  INDICES.forEach((v, k) => { view.setUint16(128 + 2 * k, v, true); view.setUint32(152 + 4 * k, v, true); });
  return bytes;
}

/** The parts of the glTF's JSON a case may change before it is written out. */
interface Parts {
  accessors: Record<string, unknown>[];
  bufferViews: Record<string, unknown>[];
  materials: Record<string, unknown>[];
  meshes: Record<string, unknown>[];
}

/** A primitive drawing the tetrahedron in a material, with any attribute or index accessor replaced. */
const prim = (material: number, attributes: Record<string, number> = {}, indices = 3): Record<string, unknown> =>
  ({ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, ...attributes }, indices, material });

function parts(): Parts {
  return {
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 0, byteOffset: 48, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 0, byteOffset: 96, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 0, byteOffset: 128, componentType: 5123, count: 12, type: "SCALAR" },
      { bufferView: 1, byteOffset: 152, componentType: 5125, count: 12, type: "SCALAR" },
      { bufferView: 0, componentType: 5126, count: 1, type: "SCALAR" },
    ],
    bufferViews: [{ byteLength: 200 }, { byteOffset: 0, byteLength: 200 }],
    materials: [{ name: "bark" }, { name: "leaf" }],
    meshes: [{ primitives: [prim(0)] }, { primitives: [prim(1)] }],
  };
}

/** Parts with one change made. */
function changed(change: (p: Parts) => void): Parts {
  const p = parts();
  change(p);
  return p;
}

const trunk = (p: Parts, material = "bark"): ReturnType<typeof trunkOf> => trunkOf(decodeGltf(JSON.stringify(p)), buffer(), material);

describe("reading the trunk out of a glTF", () => {
  test("takes the one primitive in the trunk's material, its indices as uint16 or uint32", () => {
    expect(trunk(parts())).toStrictEqual(TETRA);
    expect(trunk(changed(p => { p.meshes = [{ primitives: [prim(0, {}, 4)] }]; }))).toStrictEqual(TETRA);
  });

  test("refuses a material no primitive uses, or two use", () => {
    expect(() => trunk(parts(), "moss")).toThrow("TREE_TRUNK: 0 primitives use material moss");
    expect(() => trunk(changed(p => { p.materials = [{ name: "bark" }, { name: "bark" }]; }))).toThrow("TREE_TRUNK: 2 primitives use material bark");
  });

  test("refuses an accessor that is missing, of the wrong kind, on no buffer view, or past its view or the buffer", () => {
    const cases: [(p: Parts) => void, string][] = [
      [(p): void => { p.meshes = [{ primitives: [prim(0, { POSITION: 9 })] }]; }, "TREE_GLTF: no accessor 9"],
      [(p): void => { p.meshes = [{ primitives: [prim(0, { POSITION: 2 })] }]; }, "TREE_GLTF: accessor 2 is VEC2 of 5126, not VEC3"],
      [(p): void => { p.meshes = [{ primitives: [prim(0, {}, 5)] }]; }, "TREE_GLTF: accessor 5 is SCALAR of 5126, not SCALAR"],
      [(p): void => { p.accessors[0] = { ...p.accessors[0], bufferView: 7 }; }, "TREE_GLTF: accessor 0 names no buffer view 7"],
      [(p): void => { p.accessors[0] = { ...p.accessors[0], count: 100 }; }, "TREE_GLTF: accessor 0 runs past its buffer"],
      [(p): void => { p.bufferViews = [{ byteLength: 400 }, { byteLength: 200 }]; }, "TREE_GLTF: accessor 0 runs past its buffer"],
    ];
    for (const [change, message] of cases) expect(() => trunk(changed(change))).toThrow(message);
  });
});

describe("decoding a glTF", () => {
  test("names the first field that is missing or of the wrong kind", () => {
    const cases: [string, string][] = [
      ["[]", "TREE_GLTF: gltf is not an object"],
      ["null", "TREE_GLTF: gltf is not an object"],
      ["3", "TREE_GLTF: gltf is not an object"],
      [JSON.stringify({ ...parts(), accessors: {} }), "TREE_GLTF: accessors is not a list"],
      [JSON.stringify(changed(p => { p.accessors[1] = { ...p.accessors[1], bufferView: -1 }; })), "TREE_GLTF: accessors[1].bufferView is not a whole number"],
      [JSON.stringify(changed(p => { p.accessors[1] = { ...p.accessors[1], byteOffset: 1.5 }; })), "TREE_GLTF: accessors[1].byteOffset is not a whole number"],
      [JSON.stringify(changed(p => { p.accessors[1] = { ...p.accessors[1], count: "4" }; })), "TREE_GLTF: accessors[1].count is not a whole number"],
      [JSON.stringify(changed(p => { p.accessors[1] = { ...p.accessors[1], type: 3 }; })), "TREE_GLTF: accessors[1].type is not text"],
      [JSON.stringify(changed(p => { p.bufferViews[1] = { byteOffset: -4, byteLength: 200 }; })), "TREE_GLTF: bufferViews[1].byteOffset is not a whole number"],
      [JSON.stringify(changed(p => { p.materials[1] = {}; })), "TREE_GLTF: materials[1].name is not text"],
      [JSON.stringify(changed(p => { p.meshes[1] = { primitives: 0 }; })), "TREE_GLTF: meshes[1].primitives is not a list"],
      [JSON.stringify(changed(p => { p.meshes[1] = { primitives: [{ ...prim(1), attributes: [] }] }; })), "TREE_GLTF: meshes[1].primitives[0].attributes is not an object"],
      [JSON.stringify(changed(p => { p.meshes[1] = { primitives: [prim(1, { TEXCOORD_0: -2 })] }; })), "TREE_GLTF: meshes[1].primitives[0].TEXCOORD_0 is not a whole number"],
    ];
    for (const [text, message] of cases) expect(() => decodeGltf(text)).toThrow(message);
  });
});

describe("importing over HTTP", () => {
  // each served path and its bytes; anything else answers 404
  const served = new Map<string, Uint8Array>([
    ["/tetra.gltf", new TextEncoder().encode(JSON.stringify(parts()))], ["/tetra.bin", buffer()],
    ["/diff.jpg", Uint8Array.of(1)], ["/nor.jpg", Uint8Array.of(2)], ["/arm.jpg", Uint8Array.of(3)], ["/bark-diff.jpg", Uint8Array.of(4)], ["/bark-nor.jpg", Uint8Array.of(5)],
  ]);
  const server = createServer((req, res) => {
    const body = served.get(req.url === undefined ? "" : req.url);
    res.statusCode = body === undefined ? 404 : 200;
    res.end(body);
  });
  let base = "";
  beforeAll(async () => {
    await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    base = address === null || typeof address === "string" ? "" : `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => { await new Promise<void>(resolve => { server.close(() => { resolve(); }); }); });

  const file = (path: string): { url: string; md5: string } => {
    const bytes = served.get(path);
    if (bytes === undefined) throw new Error(`no fixture ${path}`);
    return { url: `${base}${path}`, md5: hex("md5", bytes) };
  };
  const scan = (): TreeScanSource => ({ id: "tetra", trunkMaterial: "bark", soilLine: 0, gltf: file("/tetra.gltf"), bin: file("/tetra.bin"), diffuse: file("/diff.jpg"), normal: file("/nor.jpg"), arm: file("/arm.jpg") });
  const detail = (): BarkDetailSource => ({ id: "barky", diffuse: file("/bark-diff.jpg"), normal: file("/bark-nor.jpg") });

  test("writes the repaired trunk, the textures as served and a lock of every source md5 and written sha256", async () => {
    const root = await mkdtemp(join(tmpdir(), "trees-import-")), written = await importTrees(root, [scan()], detail(), fetchBytes, keepFixtureBytes);
    const paths = [`${TRUNK_DIR}/tetra.trunk.bin`, ...["diff", "nor", "arm"].flatMap(n => TEXTURE_SIZES.map(size => `${TEXTURE_DIR}/${size}/tetra_${n}.ktx2`)), ...["diff", "nor"].flatMap(n => TEXTURE_SIZES.map(size => `${TEXTURE_DIR}/${size}/barky_${n}.ktx2`))];
    const bytes = await Promise.all(paths.map(async p => new Uint8Array(await readFile(join(root, p)))));
    expect(written).toStrictEqual(Object.fromEntries(paths.map((p, k) => [p, hex("sha256", held(bytes[k], k, bytes.length))])));
    expect(decodeTrunk(held(bytes[0], 0, bytes.length))).toStrictEqual(TETRA);
    expect(bytes.slice(1).map(b => [...b])).toStrictEqual([[1], [1], [2], [2], [3], [3], [4], [4], [5], [5]]);
    const md5 = (p: string): string => file(p).md5;
    expect(JSON.parse(await readFile(join(root, LOCK_DIR, "lock.json"), "utf8"))).toStrictEqual({
      sources: { tetra: { gltf: md5("/tetra.gltf"), bin: md5("/tetra.bin"), diffuse: md5("/diff.jpg"), normal: md5("/nor.jpg"), arm: md5("/arm.jpg") }, barky: { diffuse: md5("/bark-diff.jpg"), normal: md5("/bark-nor.jpg") } },
      written,
    });
    expect(await main(await mkdtemp(join(tmpdir(), "trees-main-")), [scan()], detail(), keepFixtureBytes)).toBe(0);
  });

  test("refuses bytes whose md5 is not the pinned one, a file the server does not have, and a server that is not there", async () => {
    const root = await mkdtemp(join(tmpdir(), "trees-refused-")), bin = file("/tetra.bin");
    await expect(importTrees(root, [{ ...scan(), bin: { ...bin, md5: "0".repeat(32) } }], detail(), fetchBytes, keepFixtureBytes))
      .rejects.toThrow(`TREE_SOURCE_DIGEST: ${bin.url} has md5 ${bin.md5}, pinned ${"0".repeat(32)}`);
    await expect(fetchBytes(`${base}/missing.jpg`)).rejects.toThrow(`TREE_FETCH: ${base}/missing.jpg answered 404`);
    await expect(main(root, [{ ...scan(), gltf: { url: `${base}/missing.gltf`, md5: "0".repeat(32) } }], detail()))
      .rejects.toThrow(`TREE_FETCH: ${base}/missing.gltf answered 404`);
    // port 9 (discard) is closed on the loopback, so the connection is refused and fetch fails
    await expect(fetchBytes("http://127.0.0.1:9/tetra.bin")).rejects.toThrow("fetch failed");
  });
});

describe("the shipped trees", () => {
  test("are the files the lock records, from the sources tree-scans.ts pins", async () => {
    const lock: unknown = JSON.parse(await readFile(join(LOCK_DIR, "lock.json"), "utf8"));
    const sources = Object.fromEntries([
      ...TREE_SCANS.map(s => [s.id, { gltf: s.gltf.md5, bin: s.bin.md5, diffuse: s.diffuse.md5, normal: s.normal.md5, arm: s.arm.md5 }]),
      [BARK_DETAIL.id, { diffuse: BARK_DETAIL.diffuse.md5, normal: BARK_DETAIL.normal.md5 }],
    ]);
    const paths = [
      ...TREE_SCANS.flatMap(s => [`${TRUNK_DIR}/${s.id}.trunk.bin`, ...["diff", "nor", "arm"].flatMap(n => TEXTURE_SIZES.map(size => `${TEXTURE_DIR}/${size}/${s.id}_${n}.ktx2`))]),
      ...["diff", "nor"].flatMap(n => TEXTURE_SIZES.map(size => `${TEXTURE_DIR}/${size}/${BARK_DETAIL.id}_${n}.ktx2`)),
    ];
    const written = Object.fromEntries(await Promise.all(paths.map(async p => [p, hex("sha256", new Uint8Array(await readFile(p)))])));
    expect(lock).toStrictEqual({ sources, written });
  });
});
