/**
 * The bark's shader as WebGL compiles and runs it (src/bark-shader.ts barkShader). A probe appended after
 * three.js's last fragment chunk writes the fragment's diffuse colour or its view-space normal to a float
 * target, so each value the bark's GLSL leaves is read whole, with no lighting after it. The expected
 * values are worked by hand from the rules the module states (the triplanar luminance over its mean, the
 * whiteout blend, the soil's colour faded out over SOIL_CREEP), or read off three.js's own standard
 * material given the same maps.
 */
import * as THREE from "three";
import { afterAll, expect, test } from "vitest";
import { DETAIL_MEAN, DETAIL_TILE, SOIL_CREEP, barkShader, type BarkMaps } from "../../src/bark-shader.js";
import { terrainHeight, wrapK } from "../../src/terrain.js";
import { held } from "../../src/util.js";

const SIDE = 64;
const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
const target = new THREE.WebGLRenderTarget(SIDE, SIDE, { type: THREE.FloatType });
/** Every program that failed to compile or link, by its logs. */
const errors: string[] = [];
renderer.debug.onShaderError = (gl, program, vertex, fragment): void => {
  errors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join("\n"));
};
afterAll(() => { target.dispose(); renderer.dispose(); });

/** A texture of float texels (red, green, blue each), rows from v = 0, read texel for texel and repeating. */
function texels(width: number, height: number, rgb: readonly THREE.Vector3[]): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(rgb.flatMap(c => [c.x, c.y, c.z, 1])), width, height, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const grey = (g: number): THREE.Vector3 => new THREE.Vector3(g, g, g);
/** A normal as a normal map stores it: (n + 1) / 2. */
const stored = (n: THREE.Vector3): THREE.Vector3 => n.clone().addScalar(1).multiplyScalar(0.5);
/** A tangent-space normal tilted toward +x: unit, and exact in a float texel. */
const TILT = new THREE.Vector3(0.6, 0, 0.8);
const FLAT = new THREE.Vector3(0, 0, 1);

/**
 * A standard material whose fragment ends by writing `probe` out, dressed first by `dress`. three.js
 * keys a program by its hook's source text, the same for every probe here, so each is keyed by name.
 */
function probed(material: THREE.MeshStandardMaterial, probe: "diffuseColor.rgb" | "normal", name: string, dress: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader): void => {
    // GLSL ES 3.00 section 8: texture results inherit sampler precision, which defaults to lowp.
    // These probes use float texels, so preserve their precision for both bark and plain materials.
    shader.fragmentShader = `precision highp sampler2D;\n${shader.fragmentShader}`;
    dress(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", `#include <dithering_fragment>\ngl_FragColor = vec4( ${probe}, 1.0 );`);
  };
  material.customProgramCacheKey = (): string => `${name} ${probe}`;
  return material;
}

const bark = (maps: BarkMaps, probe: "diffuseColor.rgb" | "normal", colour: THREE.Color, normalMap: THREE.Texture | null): THREE.MeshStandardMaterial =>
  probed(new THREE.MeshStandardMaterial({ color: colour, normalMap }), probe, "bark", shader => { barkShader(shader, maps); });

/** The bark's maps: the close-up bark's colour and normals given, the soil a flat 0.5. */
const mapsOf = (detail: THREE.DataTexture, detailNormal: THREE.DataTexture): BarkMaps => ({ detail, detailNormal, soil: texels(1, 1, [grey(0.5)]) });

/** A plane `size` across facing `facing` through `at`, its mesh unrotated, so its object normal is its world normal. */
function plane(material: THREE.Material, facing: THREE.Vector3, at: THREE.Vector3, size: number): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(size, size).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(FLAT, facing));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(at);
  return mesh;
}

/** An orthographic camera looking straight at `at` along -facing, its view `span` across. */
function looking(facing: THREE.Vector3, at: THREE.Vector3, span: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 300);
  const upright = Math.abs(facing.y) < 0.9;
  camera.up.set(0, upright ? 1 : 0, upright ? 0 : -1);
  camera.position.copy(at).addScaledVector(facing, 100);
  camera.lookAt(at);
  camera.updateMatrixWorld();
  return camera;
}

/** One fragment's probed value, and the world point at its pixel's centre on its plane. */
interface Read { readonly value: THREE.Vector3; readonly centre: THREE.Vector3 }

/** Render a mesh to the float target and read the pixels holding each of `points`, which lie on its plane. */
function render(mesh: THREE.Mesh, camera: THREE.OrthographicCamera, facing: THREE.Vector3, points: readonly THREE.Vector3[]): Read[] {
  const scene = new THREE.Scene();
  scene.add(mesh);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const reads = points.map(p => {
    const ndc = p.clone().project(camera), i = Math.floor((ndc.x + 1) / 2 * SIDE), j = Math.floor((ndc.y + 1) / 2 * SIDE);
    const px = new Float32Array(4);
    renderer.readRenderTargetPixels(target, i, j, 1, 1, px);
    const centre = new THREE.Vector3((i + 0.5) / SIDE * 2 - 1, (j + 0.5) / SIDE * 2 - 1, 0).unproject(camera);
    centre.addScaledVector(facing, p.clone().sub(centre).dot(facing));
    return { value: new THREE.Vector3().fromArray(px), centre };
  });
  renderer.setRenderTarget(null);
  mesh.geometry.dispose();
  return reads;
}

/** Each of a read's three values to four places, against the wanted. */
const expectNear = (got: THREE.Vector3, want: THREE.Vector3): void => {
  // + 0 reads a rounded -0 as 0
  expect(got.toArray().map(v => Number(v.toFixed(4)) + 0)).toStrictEqual(want.toArray().map(v => Number(v.toFixed(4)) + 0));
};

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
/** For each facing, the object point at (u, v) of the two axes its projection reads (bX = zy, bY = xz, bZ = xy). */
const ON: readonly (readonly [THREE.Vector3, (u: number, v: number) => THREE.Vector3])[] = [
  [X, (u, v): THREE.Vector3 => new THREE.Vector3(0, v, u)], [Y, (u, v): THREE.Vector3 => new THREE.Vector3(u, 0, v)], [Z, (u, v): THREE.Vector3 => new THREE.Vector3(u, v, 0)],
];
/** High over the soil, so no soil is mixed in. */
const HIGH = new THREE.Vector3(40, 500, -30);
const COLOUR = new THREE.Color(0.5, 0.4, 0.3);
const colourOf = (c: THREE.Color): THREE.Vector3 => new THREE.Vector3(c.r, c.g, c.b);

test("scales the bark's colour by the close-up grain's luminance over its mean, read along the axis each surface faces", () => {
  // a 2 x 2 checker one tile across: texel (i, j) is G[(i + j) % 2], grey, so its luminance is its value
  const G = [0.05, 0.1], g = (k: number): number => held(G[k], k, G.length);
  const maps = mapsOf(texels(2, 2, [grey(g(0)), grey(g(1)), grey(g(1)), grey(g(0))]), texels(1, 1, [stored(FLAT)]));
  const quarter = DETAIL_TILE / 4, uvs = [[quarter, quarter], [-quarter, quarter], [quarter, -quarter], [-quarter, -quarter]] as const;
  // the texel the tile's repeat puts at w along an axis: w / DETAIL_TILE across a 2-texel row
  const cell = (w: number): number => ((Math.floor(2 * w / DETAIL_TILE) % 2) + 2) % 2;
  for (const [facing, on] of ON) {
    const reads = render(plane(bark(maps, "diffuseColor.rgb", COLOUR, null), facing, HIGH, DETAIL_TILE), looking(facing, HIGH, DETAIL_TILE * 1.25), facing,
      uvs.map(([u, v]) => on(u, v).add(HIGH)));
    uvs.forEach(([u, v], k) => {
      expectNear(held(reads[k], k, reads.length).value, colourOf(COLOUR).multiplyScalar(g((cell(u) + cell(v)) % 2) / DETAIL_MEAN));
    });
  }
  expect(errors).toStrictEqual([]);
});

test("turns the normal to the close-up grain's, whiteout-blended over the surface's along the axis each surface faces", () => {
  const maps = mapsOf(texels(1, 1, [grey(DETAIL_MEAN)]), texels(1, 1, [stored(TILT)]));
  // the whiteout blend of the grain's (0.6, 0, 0.8) over each face, swizzled back to the world
  // (Golus 2017): facing x it is (|n.z|, n.y, n.x), facing y (n.x, |n.z|, n.y), facing z n itself
  const want = [new THREE.Vector3(0.8, 0, 0.6), new THREE.Vector3(0.6, 0.8, 0), new THREE.Vector3(0.6, 0, 0.8)];
  ON.forEach(([facing], k) => {
    const camera = looking(facing, HIGH, DETAIL_TILE * 1.25);
    const reads = render(plane(bark(maps, "normal", COLOUR, null), facing, HIGH, DETAIL_TILE), camera, facing, [HIGH]);
    expectNear(held(reads[0], 0, reads.length).value, held(want[k], k, want.length).clone().transformDirection(camera.matrixWorldInverse));
  });
  expect(errors).toStrictEqual([]);
});

test("adds only the grain's tilt from the surface to the scan's mapped normal: grain that leans with the surface leaves it as three.js maps it", () => {
  // a face between x and z reads both planes, half each; the grain's (0.6, 0, 0.8) blended over each
  // sums to 1.324 times the face's own normal, so once normalised it tilts nothing
  const facing = new THREE.Vector3(1, 0, 1).normalize(), scan = texels(1, 1, [stored(TILT)]);
  const maps = mapsOf(texels(1, 1, [grey(DETAIL_MEAN)]), texels(1, 1, [stored(TILT)]));
  const camera = looking(facing, HIGH, DETAIL_TILE * 1.25);
  const got = render(plane(bark(maps, "normal", COLOUR, scan), facing, HIGH, DETAIL_TILE), camera, facing, [HIGH]);
  const plain = probed(new THREE.MeshStandardMaterial({ color: COLOUR, normalMap: scan }), "normal", "plain", () => undefined);
  const want = held(render(plane(plain, facing, HIGH, DETAIL_TILE), camera, facing, [HIGH])[0], 0, 1).value;
  // the scan's map does tilt it: the mapped normal leans 0.6 off the face's, its cosine to it 0.8
  expect(want.dot(facing.clone().transformDirection(camera.matrixWorldInverse))).toBeCloseTo(0.8, 4);
  expectNear(held(got[0], 0, got.length).value, want);
  expect(errors).toStrictEqual([]);
});

/** soil.ts's damp and dry patches at (x, z), worked in double precision from the waves its docstring states. */
function soilShade(x: number, z: number): number {
  const damp = 0.6 * (0.7 * Math.sin(wrapK(0.18) * x + 1.3) * Math.sin(wrapK(0.21) * z + 0.4) + 0.3 * Math.sin(wrapK(0.13) * x - wrapK(0.16) * z + 2.2))
    + 0.25 * Math.sin(wrapK(0.6) * x + 2.1) * Math.sin(wrapK(0.55) * z + 0.9);
  return Math.min(1.15, Math.max(0.6, 0.92 + damp * 0.35));
}

test("takes the soil's own colour below the soil, and fades it out to the bark's by SOIL_CREEP above it", () => {
  // grain at its mean, so the bark keeps its colour and the creep is SOIL_CREEP
  const maps = mapsOf(texels(1, 1, [grey(DETAIL_MEAN)]), texels(1, 1, [stored(FLAT)]));
  // a face 8 across at z = 2, x from 0 to 8, standing from 3 under the soil to 5 over it, read from 1 under
  // to 4.5 over, past the creep; its rise over the soil runs linearly between its corners' rises, as the
  // vertex shader passes it
  const at = new THREE.Vector3(4, terrainHeight(4, 2) + 1, 2), h0 = terrainHeight(0, 2), h1 = terrainHeight(8, 2);
  const points = [-2, -0.5, 1, 1.5, 2.5, 3.5].map(up => new THREE.Vector3(5, at.y + up, 2));
  const reads = render(plane(bark(maps, "diffuseColor.rgb", COLOUR, null), Z, at, 8), looking(Z, at, 8), Z, points);
  expect(reads.length).toBe(6);
  for (const { value, centre } of reads) {
    const rise = centre.y - (h0 + (h1 - h0) * centre.x / 8), t = Math.min(1, Math.max(0, rise / SOIL_CREEP)), mix = 1 - t * t * (3 - 2 * t);
    // the soil's colour: its flat texel, times its patches, times its tint vec3(1.0, 0.98, 0.95)
    const soil = new THREE.Vector3(1, 0.98, 0.95).multiplyScalar(0.5 * soilShade(centre.x, centre.z));
    expectNear(value, colourOf(COLOUR).lerp(soil, mix));
  }
  expect(errors).toStrictEqual([]);
});
