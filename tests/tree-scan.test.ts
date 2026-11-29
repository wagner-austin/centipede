/**
 * The trunk binary and its handling (src/tree-scan.ts): encode and decode round-trip over generated
 * meshes, decode refuses what encode never writes, each refusal by its code; a data URL's bytes; and
 * a trunk stood in its soil against a reference written from the docstring's rule.
 */
import { describe, expect, test } from "vitest";
import { dataUrlBytes, decodeTrunk, encodeTrunk, standInSoil, type TrunkMesh } from "../src/tree-scan.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** A generated mesh: n vertices of random floats (float32-exact) and m triangles of indices into them. */
function randomMesh(rng: () => number, n: number, triangles: number): TrunkMesh {
  const f = (count: number): Float32Array => Float32Array.from({ length: count }, () => (rng() - 0.5) * 10);
  return { positions: f(n * 3), normals: f(n * 3), uvs: f(n * 2), indices: Uint32Array.from({ length: triangles * 3 }, () => Math.floor(rng() * n)) };
}

const bytesOf = (mesh: TrunkMesh): number[] => [...encodeTrunk(mesh)];

describe("the trunk binary", () => {
  test("round-trips every generated mesh: decode of encode gives back each array exactly", () => {
    const rng = seededRandom(20261128);
    for (let c = 0; c < 200; c++) {
      const n = 1 + Math.floor(rng() * 40), mesh = randomMesh(rng, n, Math.floor(rng() * 30));
      const back = decodeTrunk(encodeTrunk(mesh));
      expect(back.positions).toStrictEqual(mesh.positions);
      expect(back.normals).toStrictEqual(mesh.normals);
      expect(back.uvs).toStrictEqual(mesh.uvs);
      expect(back.indices).toStrictEqual(mesh.indices);
    }
  });

  test("is laid out as its docstring says: TRNK, the counts, positions, normals, uvs, indices, little-endian", () => {
    const mesh: TrunkMesh = { positions: Float32Array.of(1, 2, 3), normals: Float32Array.of(0, 1, 0), uvs: Float32Array.of(0.5, 0.25),
      indices: Uint32Array.of(0, 0, 0) };
    const b = encodeTrunk(mesh), view = new DataView(b.buffer);
    // 12 header bytes, 32 a vertex, 4 an index
    expect(b.length).toBe(12 + 32 + 12);
    expect([...b.subarray(0, 4)]).toStrictEqual([0x54, 0x52, 0x4e, 0x4b]);
    expect(view.getUint32(4, true)).toBe(1);
    expect(view.getUint32(8, true)).toBe(3);
    const floats = Array.from({ length: 8 }, (_, k) => view.getFloat32(12 + k * 4, true));
    expect(floats).toStrictEqual([1, 2, 3, 0, 1, 0, 0.5, 0.25]);
    // 1.0 as a little-endian float32 is 00 00 80 3f
    expect([...b.subarray(12, 16)]).toStrictEqual([0, 0, 0x80, 0x3f]);
    expect([44, 48, 52].map(o => view.getUint32(o, true))).toStrictEqual([0, 0, 0]);
  });

  test("round-trips the empty mesh, a header alone in exactly its 12 bytes", () => {
    const empty: TrunkMesh = { positions: new Float32Array(0), normals: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0) };
    const b = encodeTrunk(empty);
    expect(b.length).toBe(12);
    expect(decodeTrunk(b)).toStrictEqual(empty);
  });

  test("decodes from a view into a larger buffer, at its own offset", () => {
    const mesh = randomMesh(seededRandom(7), 5, 4), inner = encodeTrunk(mesh);
    const outer = new Uint8Array(inner.length + 9);
    outer.set(inner, 5);
    expect(decodeTrunk(outer.subarray(5, 5 + inner.length)).indices).toStrictEqual(mesh.indices);
  });

  test("refuses bytes that do not open TRNK, or too few to hold the header", () => {
    const good = encodeTrunk(randomMesh(seededRandom(3), 3, 1));
    for (let k = 0; k < 4; k++) {
      const bad = Uint8Array.from(good);
      bad[k] = held(bad[k], k, bad.length) ^ 1;
      expect(() => decodeTrunk(bad)).toThrow("TRUNK_MAGIC: the bytes are not a trunk mesh");
    }
    expect(() => decodeTrunk(good.subarray(0, 11))).toThrow("TRUNK_MAGIC");
    expect(() => decodeTrunk(new Uint8Array(0))).toThrow("TRUNK_MAGIC");
  });

  test("refuses a length its counts do not give, a byte short or long", () => {
    const good = encodeTrunk(randomMesh(seededRandom(4), 3, 1));
    // 3 vertices and 3 indices: 12 + 96 + 12 = 120 bytes
    expect(good.length).toBe(120);
    expect(() => decodeTrunk(good.subarray(0, 119))).toThrow("TRUNK_LENGTH: 3 vertices and 3 indices take 120 bytes, not 119");
    const long = new Uint8Array(121);
    long.set(good);
    expect(() => decodeTrunk(long)).toThrow("TRUNK_LENGTH: 3 vertices and 3 indices take 120 bytes, not 121");
  });

  test("refuses on decode an index count that is not whole triangles, and an index past the vertices", () => {
    const two = Uint8Array.from(bytesOf({ positions: new Float32Array(6), normals: new Float32Array(6), uvs: new Float32Array(4), indices: Uint32Array.of(0, 1, 1) }));
    const view = new DataView(two.buffer);
    view.setUint32(12 + 64 + 8, 2, true);
    expect(() => decodeTrunk(two)).toThrow("TRUNK_SHAPE: index 2 names no vertex of 2");
    // drop one index and say so in the count: 2 indices are no triangle
    const short = two.slice(0, two.length - 4);
    new DataView(short.buffer).setUint32(8, 2, true);
    expect(() => decodeTrunk(short)).toThrow("TRUNK_SHAPE: 2 indices are not whole triangles");
  });

  test("refuses to encode arrays that disagree on the vertex count, broken triangles, or an index past the vertices", () => {
    const ok = randomMesh(seededRandom(5), 4, 2);
    expect(() => encodeTrunk({ ...ok, normals: new Float32Array(9) })).toThrow("TRUNK_SHAPE: 12 position, 9 normal and 8 uv values are not one vertex count");
    expect(() => encodeTrunk({ ...ok, uvs: new Float32Array(6) })).toThrow("TRUNK_SHAPE: 12 position, 12 normal and 6 uv values");
    expect(() => encodeTrunk({ ...ok, positions: new Float32Array(10) })).toThrow("TRUNK_SHAPE: 10 position");
    expect(() => encodeTrunk({ ...ok, indices: Uint32Array.of(0, 1) })).toThrow("TRUNK_SHAPE: 2 indices are not whole triangles");
    expect(() => encodeTrunk({ ...ok, indices: Uint32Array.of(0, 1, 4) })).toThrow("TRUNK_SHAPE: index 4 names no vertex of 4");
    // the last vertex is a vertex: encoded, and decoded back to the same triangle
    expect(decodeTrunk(encodeTrunk({ ...ok, indices: Uint32Array.of(0, 1, 3) })).indices).toStrictEqual(Uint32Array.of(0, 1, 3));
  });
});

describe("a data URL", () => {
  test("gives back every byte value from its base64", () => {
    const all = Uint8Array.from({ length: 256 }, (_, k) => k);
    const url = `data:application/octet-stream;base64,${btoa(String.fromCharCode(...all))}`;
    expect(dataUrlBytes(url)).toStrictEqual(all);
    expect(dataUrlBytes("data:;base64,")).toStrictEqual(new Uint8Array(0));
  });

  test("refuses what is not a base64 data URL", () => {
    // the base64 runs to the URL's end: one with a line after it is not one
    for (const url of ["data:text/plain,abc", "http://x/a.bin", "data:a;base64", " data:a;base64,AA==", "data:a;base64,AA==\nAA=="]) {
      expect(() => dataUrlBytes(url)).toThrow("TRUNK_DATA_URL: not a base64 data URL");
    }
  });
});

/** The rule as the docstring states it, written plainly: keep a triangle whose highest corner is above soil - buried. */
function referenceStand(mesh: TrunkMesh, soil: number, buried: number): { triangles: number[][]; uvs: number[][] } {
  const triangles: number[][] = [], uvs: number[][] = [];
  const p = (v: number): number[] => [0, 1, 2].map(a => {
    const k = v * 3 + a, x = held(mesh.positions[k], k, mesh.positions.length);
    return a === 1 ? x - soil : x;
  });
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const vs = [0, 1, 2].map(c => held(mesh.indices[t + c], t + c, mesh.indices.length));
    if (Math.max(...vs.map(v => held(mesh.positions[v * 3 + 1], v * 3 + 1, mesh.positions.length))) > soil - buried) {
      triangles.push(vs.flatMap(p));
      uvs.push(vs.flatMap(v => [held(mesh.uvs[v * 2], v * 2, mesh.uvs.length), held(mesh.uvs[v * 2 + 1], v * 2 + 1, mesh.uvs.length)]));
    }
  }
  return { triangles, uvs };
}

describe("a trunk stood in its soil", () => {
  test("keeps, lowered by the soil line, exactly the triangles reaching above soil - buried, with their own normals and uvs", () => {
    const rng = seededRandom(11);
    for (let c = 0; c < 100; c++) {
      const mesh = randomMesh(rng, 2 + Math.floor(rng() * 30), 1 + Math.floor(rng() * 25));
      const soil = rng() * 4 - 2, buried = rng() * 0.5, stood = standInSoil(mesh, soil, buried), want = referenceStand(mesh, soil, buried);
      const got: number[][] = [], gotUv: number[][] = [];
      for (let t = 0; t < stood.indices.length; t += 3) {
        const vs = [0, 1, 2].map(k => held(stood.indices[t + k], t + k, stood.indices.length));
        got.push(vs.flatMap(v => [0, 1, 2].map(a => held(stood.positions[v * 3 + a], v * 3 + a, stood.positions.length))));
        gotUv.push(vs.flatMap(v => [held(stood.uvs[v * 2], v * 2, stood.uvs.length), held(stood.uvs[v * 2 + 1], v * 2 + 1, stood.uvs.length)]));
      }
      // float32 storage: the lowered y is rounded once
      expect(got.length).toBe(want.triangles.length);
      got.forEach((tri, t) => {
        const wanted = held(want.triangles[t], t, want.triangles.length);
        tri.forEach((x, q) => expect(x).toBeCloseTo(held(wanted[q], q, wanted.length), 5));
      });
      expect(gotUv).toStrictEqual(want.uvs.map(u => u.map(x => Math.fround(x))));
      // every vertex kept is used, and the arrays agree on the count
      const n = stood.positions.length / 3;
      expect(new Set(stood.indices).size).toBe(n);
      expect(stood.normals.length).toBe(n * 3);
      expect(stood.uvs.length).toBe(n * 2);
    }
  });

  test("keeps its vertices in their order, each with its own normal, and drops a vertex only buried triangles held", () => {
    // vertex 0 is buried and held only by the buried triangle 0 1 2 (all corners at -1); 3 4 5 reach above
    const mesh: TrunkMesh = {
      positions: Float32Array.of(0, -1, 0, 1, -1, 0, 0, -1, 1, 0, 2, 0, 1, 2, 0, 0, 2, 1),
      normals: Float32Array.of(0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0, 6),
      uvs: Float32Array.of(0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5),
      indices: Uint32Array.of(0, 1, 2, 5, 4, 3, 3, 4, 1),
    };
    const stood = standInSoil(mesh, 0.5, 0.1);
    // kept: 5 4 3 and 3 4 1; vertices 1, 3, 4, 5 in their order become 0, 1, 2, 3
    expect([...stood.indices]).toStrictEqual([3, 2, 1, 1, 2, 0]);
    expect([...stood.normals].filter((_, q) => q % 3 === 2)).toStrictEqual([2, 4, 5, 6]);
    expect([...stood.positions].filter((_, q) => q % 3 === 1)).toStrictEqual([-1.5, 1.5, 1.5, 1.5]);
    // a triangle at exactly soil - buried is buried; a hair above is kept
    const flat = (y: number): TrunkMesh => ({ positions: Float32Array.of(0, y, 0, 1, y, 0, 0, y, 1), normals: new Float32Array(9), uvs: new Float32Array(6), indices: Uint32Array.of(0, 1, 2) });
    expect(standInSoil(flat(0.25), 0.5, 0.25).indices.length).toBe(0);
    expect(standInSoil(flat(0.2501), 0.5, 0.25).indices.length).toBe(3);
  });
});
