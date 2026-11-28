/**
 * The geometry helpers and the trail, checked against values worked by hand: reading a list by index,
 * a bone of no length, merging geometries with and without colours and uvs, a mesh's triangles
 * whether indexed or not, and points along a straight trail, before its head and past its end.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { trianglesAt } from "../src/rocks.js";
import { StoneField } from "../src/stones.js";
import { Trail } from "../src/trail.js";
import { at, atF32, atI32, atNum, atU32, mergePlaced, setBone } from "../src/util.js";

describe("at", () => {
  test("gives the element at an index and names an index that holds none", () => {
    expect(at(["a", "b"], 1)).toBe("b");
    expect(() => at(["a", "b"], 2)).toThrow("INDEX_OUT_OF_RANGE: index 2 of a list of 2");
    expect(() => at(new Float32Array(3), -1)).toThrow("INDEX_OUT_OF_RANGE: index -1 of a list of 3");
  });

  test("for each typed array the bark search reads, gives its element and names an index that holds none, as at does", () => {
    // 0.1 is held exactly by an array of numbers, 0.5 by a Float32Array, -7 by an Int32Array, 2^32 - 1
    // (its largest) by a Uint32Array
    expect([atNum([3, 0.1], 1), atF32(Float32Array.of(0.5, 2), 0), atI32(Int32Array.of(-7, 2), 0), atU32(Uint32Array.of(1, 2 ** 32 - 1), 1)])
      .toStrictEqual([0.1, 0.5, -7, 2 ** 32 - 1]);
    for (const i of [-1, 2, 1.5]) {
      const named = `INDEX_OUT_OF_RANGE: index ${i} of a list of 2`;
      expect(() => atNum([0, 0], i)).toThrow(named);
      expect(() => atF32(new Float32Array(2), i)).toThrow(named);
      expect(() => atI32(new Int32Array(2), i)).toThrow(named);
      expect(() => atU32(new Uint32Array(2), i)).toThrow(named);
    }
  });
});

describe("setBone", () => {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2);
  const placed = (idx: number): { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 } => {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    mesh.getMatrixAt(idx, m);
    m.decompose(p, q, s);
    return { p, q, s };
  };

  test("lays a unit bone from a to b, its length along it and its thickness across", () => {
    setBone(mesh, 0, new THREE.Vector3(1, 2, 3), new THREE.Vector3(1, 2, 5), 0.1);
    const { p, q, s } = placed(0);
    expect(p.toArray()).toStrictEqual([1, 2, 3]);
    expect(s.x).toBeCloseTo(0.1, 6); expect(s.y).toBeCloseTo(2, 6); expect(s.z).toBeCloseTo(0.1, 6);
    // the bone's own +y now points along +z
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    expect(along.z).toBeCloseTo(1, 6);
  });

  test("a bone with no length stands straight up, at a sliver of length rather than none", () => {
    const a = new THREE.Vector3(4, 0, 4);
    setBone(mesh, 1, a, a.clone(), 0.2);
    const { q, s } = placed(1);
    expect(s.y).toBeCloseTo(1e-4, 9);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(q).y).toBeCloseTo(1, 9);
  });
});

describe("mergePlaced", () => {
  test("moves each part by its matrix, colours a part without vertex colours, and zeros missing uvs", () => {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    tri.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    const coloured = tri.clone();
    coloured.setAttribute("color", new THREE.Float32BufferAttribute([0.1, 0.2, 0.3, 0.1, 0.2, 0.3, 0.1, 0.2, 0.3], 3));
    coloured.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    const g = mergePlaced([
      { geo: tri, matrix: new THREE.Matrix4().makeTranslation(10, 0, 0), color: new THREE.Color(1, 0, 0) },
      { geo: tri, matrix: new THREE.Matrix4() },
      { geo: coloured, matrix: new THREE.Matrix4() },
    ]);
    const pos = g.getAttribute("position"), col = g.getAttribute("color"), uv = g.getAttribute("uv");
    expect(pos.count).toBe(9);
    expect([pos.getX(1), pos.getY(1), pos.getZ(1)]).toStrictEqual([11, 0, 0]);
    expect([col.getX(0), col.getY(0), col.getZ(0)]).toStrictEqual([1, 0, 0]);
    expect([col.getX(3), col.getY(3), col.getZ(3)]).toStrictEqual([1, 1, 1]);
    expect(col.getZ(6)).toBeCloseTo(0.3, 6);
    expect([uv.getX(1), uv.getY(1)]).toStrictEqual([0, 0]);
    expect([uv.getX(7), uv.getY(7)]).toStrictEqual([1, 0]);
  });
});

describe("trianglesAt", () => {
  test("lists an unindexed mesh's corners in order, offset", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    expect([...trianglesAt(g, 1, 2, 3)]).toStrictEqual([1, 2, 3, 2, 2, 3, 1, 3, 3]);
  });

  test("lists an indexed mesh's corners through its index", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    g.setIndex([2, 1, 0]);
    expect([...trianglesAt(g, 0, 0, 0)]).toStrictEqual([0, 1, 0, 1, 0, 0, 0, 0, 0]);
  });
});

describe("a straight trail", () => {
  // 460 points 0.03 apart: 13.8 of path behind the head
  const trail = new Trail(0, 0, 0, new StoneField());
  const point = (s: number): number[] => { const p = trail.point(s, { x: 0, z: 0 }); return [p.x, p.z]; };

  test("runs back along -z from a head facing +z", () => {
    expect(point(5)[0]).toBeCloseTo(0, 12);
    expect(point(5)[1]).toBeCloseTo(-5, 9);
    expect(point(13.8)[1]).toBeCloseTo(-13.8, 9);
  });

  test("goes on ahead of the head along its heading, and stops at its own end", () => {
    expect(point(-2)).toStrictEqual([0, 2]);
    expect(point(20)[1]).toBeCloseTo(-13.8, 9);
    expect(point(1e9)).toStrictEqual(point(20));
  });
});
