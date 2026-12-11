/**
 * Exact geometry parity tests for mergePlaced (src/util.ts) across unindexed and indexed parts,
 * pure translations and general affine transforms, vertex colors, fallback colors, UVs, zero
 * normals, and empty part lists, plus writeCoreNormals (src/skeleton.ts) on degenerate rings.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CORE_RADIAL, CORE_RINGS } from "../src/model.js";
import { writeCoreNormals } from "../src/skeleton.js";
import { held, mergePlaced, type Placed } from "../src/util.js";

/** Independent reference merge using Three.js Vector3/Matrix4/Matrix3 and BufferGeometry.computeBoundingSphere. */
function referenceMerge(parts: readonly Placed[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.geo.index ? p.geo.index.count : p.geo.getAttribute("position").count;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  const col = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let o = 0;
  for (const { geo, matrix, color } of parts) {
    const P = geo.getAttribute("position"), N = geo.getAttribute("normal");
    const C = geo.hasAttribute("color") ? geo.getAttribute("color") : null;
    const U = geo.hasAttribute("uv") ? geo.getAttribute("uv") : null;
    const idx = geo.index, m = idx ? idx.count : P.count;
    nm.getNormalMatrix(matrix);
    for (let k = 0; k < m; k++, o++) {
      const i = idx ? idx.getX(k) : k;
      v.set(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(matrix);
      pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      v.set(N.getX(i), N.getY(i), N.getZ(i)).applyMatrix3(nm).normalize();
      nrm[o * 3] = v.x; nrm[o * 3 + 1] = v.y; nrm[o * 3 + 2] = v.z;
      if (C) { col[o * 3] = C.getX(i); col[o * 3 + 1] = C.getY(i); col[o * 3 + 2] = C.getZ(i); }
      else { col[o * 3] = color ? color.r : 1; col[o * 3 + 1] = color ? color.g : 1; col[o * 3 + 2] = color ? color.b : 1; }
      if (U) { uv[o * 2] = U.getX(i); uv[o * 2 + 1] = U.getY(i); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

function makeTri(indexed: boolean, withColor: boolean, withUv: boolean, zeroNormal = false): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0.5, 0, 0, 1, 0.5], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(zeroNormal ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 1, 0, 1, 0, 1, 0, 0], 3));
  if (withColor) g.setAttribute("color", new THREE.Float32BufferAttribute([0.2, 0.4, 0.6, 0.3, 0.5, 0.7, 0.8, 0.1, 0.2], 3));
  if (withUv) g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  if (indexed) g.setIndex([0, 1, 2]);
  return g;
}

describe("mergePlaced", () => {
  test("handles empty input cleanly with zero bounding sphere", () => {
    const empty = mergePlaced([]);
    expect(empty.getAttribute("position").count).toBe(0);
    expect(empty.boundingSphere?.radius).toBe(0);
  });

  test("matches Three.js reference across indexed/unindexed, pure translation/affine, colors, UVs and zero normals", () => {
    const rotScale = new THREE.Matrix4().compose(
      new THREE.Vector3(3, -1, 2),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
      new THREE.Vector3(1.5, 0.8, 1.2),
    );
    const trans = new THREE.Matrix4().makeTranslation(-4, 2.5, 6);
    const parts: Placed[] = [
      { geo: makeTri(false, true, true), matrix: trans },
      { geo: makeTri(false, false, false), matrix: rotScale, color: new THREE.Color(0.5, 0.25, 0.75) },
      { geo: makeTri(false, false, false, true), matrix: rotScale },
      { geo: makeTri(true, true, true), matrix: trans },
      { geo: makeTri(true, false, false), matrix: rotScale, color: new THREE.Color(0.1, 0.9, 0.3) },
      { geo: makeTri(true, false, false, true), matrix: rotScale },
    ];
    const got = mergePlaced(parts), want = referenceMerge(parts);
    for (const attr of ["position", "normal", "color", "uv"] as const) {
      const a = got.getAttribute(attr).array, b = want.getAttribute(attr).array;
      expect(a.length).toBe(b.length);
      for (let i = 0; i < a.length; i++) expect(held(a[i], i, a.length)).toBeCloseTo(held(b[i], i, b.length), 5);
    }
    expect(got.boundingSphere).not.toBeNull();
    expect(want.boundingSphere).not.toBeNull();
    if (got.boundingSphere && want.boundingSphere) {
      expect(got.boundingSphere.center.distanceTo(want.boundingSphere.center)).toBeLessThan(1e-5);
      expect(got.boundingSphere.radius).toBeCloseTo(want.boundingSphere.radius, 5);
    }
  });
});

describe("writeCoreNormals", () => {
  test("writes zero-safe unit normals for collapsed and cylindrical core rings", () => {
    const count = CORE_RINGS * CORE_RADIAL;
    const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const nrm = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    // All-zero collapsed tube exercises len === 0 fallback without NaNs.
    writeCoreNormals(pos, nrm);
    for (let i = 0; i < nrm.array.length; i++) expect(held(nrm.array[i], i, nrm.array.length)).toBe(0);
    // Unit cylinder along +z produces outward radial unit normals.
    for (let r = 0; r < CORE_RINGS; r++) {
      for (let k = 0; k < CORE_RADIAL; k++) {
        const a = (k / CORE_RADIAL) * Math.PI * 2;
        pos.setXYZ(r * CORE_RADIAL + k, Math.cos(a), Math.sin(a), r * 0.1);
      }
    }
    writeCoreNormals(pos, nrm);
    for (let i = 0; i < count; i++) {
      expect(Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i))).toBeCloseTo(1, 5);
    }
  });
});
