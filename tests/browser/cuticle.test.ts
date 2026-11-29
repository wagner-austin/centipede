/**
 * The plate cuticle against its specification, docs/plans/body-antennae.md ("The cuticle"): the plan's
 * packing of a field into map bytes, checked on small fields worked by hand; the game's cuticle field,
 * texel for texel, against the plan's built independently (reference-cuticle.ts); and the plates'
 * delivered normal and roughness maps and material, against the plan's packing of that field and its
 * stated material.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { context2d } from "../../src/canvas.js";
import { buildModel, cuticle } from "../../src/model.js";
import { held } from "../../src/util.js";
import { referenceCuticle, referenceNormalBytes, referenceRoughBytes, TILE, type Readable } from "./reference-cuticle.js";

/** The RGBA bytes of a texture's canvas. */
function bytesOf(t: THREE.Texture | null): Uint8Array {
  if (t === null) throw new Error("NO_TEXTURE");
  const img: unknown = t.image;
  if (!(img instanceof HTMLCanvasElement)) throw new Error("TEXTURE_NOT_CANVAS");
  return new Uint8Array(context2d(img).getImageData(0, 0, img.width, img.height).data);
}

/** How many bytes two maps differ in; a count, so a failure reports at once rather than diffing every byte. */
function mismatches(a: Uint8Array, b: Uint8Array): number {
  let n = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (held(a[i], i, a.length) !== held(b[i], i, b.length)) n++;
  return n;
}

/** The bytes of texel (x, y) of a 4 by 4 packed map: tile row y is image row 3 - y. */
const texel = (bytes: Uint8Array, x: number, y: number): number[] => Array.from(bytes.subarray(((3 - y) * 4 + x) * 4, ((3 - y) * 4 + x) * 4 + 4));

/** A 4 by 4 field, flat but for one height of 1 at (bx, by). */
function bump(bx: number, by: number): Readable {
  const height = new Float64Array(16);
  height[by * 4 + bx] = 1;
  return { height, rough: new Float64Array(16), n: 4 };
}

describe("the plan's packing, worked by hand", () => {
  // a slope s along x gives the normal (-s, 0, 1) / sqrt(s² + 1); packed (c / 2 + 1/2) 255:
  // at s = 1, -1/sqrt 2 -> 0.1464 * 255 = 37.34 -> 37, 0 -> 127.5 -> 128, 1/sqrt 2 -> 217.66 -> 218;
  // at s = 2, -2/sqrt 5 -> 0.0528 * 255 = 13.46 -> 13, 1/sqrt 5 -> 0.7236 * 255 = 184.52 -> 185
  test("a single raised texel tilts its four neighbours' normals away from it, and wraps at the edges", () => {
    const b = referenceNormalBytes(bump(1, 1), 1);
    // left of it the height rises along +x, so the normal leans to -x; right of it, to +x
    expect(texel(b, 0, 1)).toEqual([37, 128, 218, 255]);
    expect(texel(b, 2, 1)).toEqual([218, 128, 218, 255]);
    // below it (smaller v) the height rises along +y; above it, falls
    expect(texel(b, 1, 0)).toEqual([128, 37, 218, 255]);
    expect(texel(b, 1, 2)).toEqual([128, 218, 218, 255]);
    // on top, and far from it, flat
    expect(texel(b, 1, 1)).toEqual([128, 128, 255, 255]);
    expect(texel(b, 3, 3)).toEqual([128, 128, 255, 255]);
    expect(texel(referenceNormalBytes(bump(1, 1), 2), 0, 1)).toEqual([13, 128, 185, 255]);
    // a raised corner texel's neighbours across both edges
    const c = referenceNormalBytes(bump(3, 0), 1);
    expect(texel(c, 0, 0)).toEqual([218, 128, 218, 255]);
    expect(texel(c, 3, 3)).toEqual([128, 37, 218, 255]);
  });

  test("roughness is grey at itself times 255, rounded, opaque, tile row y at image row n - 1 - y", () => {
    const rough = Float64Array.from([0, 0.5, 1, 0.2, ...new Array<number>(12).fill(0.25)]);
    const b = referenceRoughBytes({ height: new Float64Array(16), rough, n: 4 });
    // 0.5 * 255 = 127.5 -> 128; 0.2 * 255 = 51; 0.25 * 255 = 63.75 -> 64
    expect([0, 1, 2, 3].map(x => texel(b, x, 0))).toEqual([[0, 0, 0, 255], [128, 128, 128, 255], [255, 255, 255, 255], [51, 51, 51, 255]]);
    expect(texel(b, 2, 3)).toEqual([64, 64, 64, 255]);
  });
});

describe("the plates' cuticle", () => {
  test("is the plan's field texel for texel, height and roughness", () => {
    const game = cuticle(12), plan = referenceCuticle(12);
    expect(game.n).toBe(TILE);
    let dh = 0, dr = 0;
    const read = (field: ArrayLike<number>, k: number): number => held(field[k], k, field.length);
    for (let k = 0; k < TILE * TILE; k++) {
      dh = Math.max(dh, Math.abs(read(game.height, k) - read(plan.height, k)));
      dr = Math.max(dr, Math.abs(read(game.rough, k) - read(plan.rough, k)));
    }
    // the game's field is held in single precision and the plan's in double: measured on 2026-11-28 they
    // part by at most 5.9e-8 in height and 9.4e-8 in roughness, a step or two of single precision at
    // these magnitudes, against the 8e-5 a pit still adds at the edge of its square
    expect(dh).toBeLessThan(1e-6);
    expect(dr).toBeLessThan(1e-6);
  });

  test("its maps on the plates are the plan's packing of it at relief 2.5, and the material is the plan's", () => {
    const plates = buildModel(new THREE.Scene()).tergites.material;
    if (!(plates instanceof THREE.MeshPhysicalMaterial)) throw new Error("PLATES_NOT_PHYSICAL");
    const field = cuticle(12);
    expect(mismatches(bytesOf(plates.normalMap), referenceNormalBytes(field, 2.5))).toBe(0);
    expect(mismatches(bytesOf(plates.roughnessMap), referenceRoughBytes(field))).toBe(0);
    expect(plates.normalMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(plates.roughnessMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(plates.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(plates.bumpMap).toBe(null);
    expect(plates.normalScale.toArray()).toEqual([1, 1]);
    expect(plates.roughness).toBe(1);
    expect(plates.color.getHex()).toBe(0xffffff);
    expect([plates.clearcoat, plates.clearcoatRoughness, plates.envMapIntensity]).toEqual([0.55, 0.3, 0.6]);
  });
});
