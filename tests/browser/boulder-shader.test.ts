/**
 * Real-Chromium WebGL verification of triplanar boulder shading (src/boulder-shader.ts,
 * src/boulders.ts, board task 8d4f518b):
 * - Float-target probes with explicit `precision highp sampler2D;` (tech/glsl-sampler-precision)
 *   confirm exact triplanar colour and Golus whiteout normal mapping across all six signed axis
 *   faces and diagonal wall-to-crown transitions.
 * - Rendered tall steep boulder faces along the prior oblique projection's null direction
 *   (-0.5, 1, -0.5) retain crisp vertical colour and relief detail matching the horizontal crown,
 *   compared directly against the old oblique UV projection on the same geometry.
 */
import * as THREE from "three";
import { afterAll, expect, test } from "vitest";
import {
  BOULDER_COLOR_TILE,
  BOULDER_NORMAL_TILE,
  boulderShader,
  type BoulderMaps,
} from "../../src/boulder-shader.js";
import { boulderMaterials, boulderScans } from "../../src/boulders.js";
import { treeParts } from "../../src/tree-mesh.js";
import { standTree } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";

const SIDE = 64;
const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
const floatTarget = new THREE.WebGLRenderTarget(SIDE, SIDE, { type: THREE.FloatType });
const errors: string[] = [];
renderer.debug.onShaderError = (gl, program, vertex, fragment): void => {
  errors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join("\n"));
};
afterAll(() => { floatTarget.dispose(); renderer.dispose(); });

/** Build a nearest-filtered repeating float DataTexture from RGB vectors. */
function floatTex(width: number, height: number, rgb: readonly THREE.Vector3[]): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(rgb.flatMap(c => [c.x, c.y, c.z, 1])), width, height, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const stored = (n: THREE.Vector3): THREE.Vector3 => n.clone().addScalar(1).multiplyScalar(0.5);
const FLAT = new THREE.Vector3(0, 0, 1);
const TILT = new THREE.Vector3(0.6, 0, 0.8);

/** Standard material configured with boulderShader and a float probe output. */
function probedBoulder(maps: BoulderMaps, probe: "diffuseColor.rgb" | "normal", key: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.FrontSide });
  mat.onBeforeCompile = (shader): void => {
    // GLSL ES 3.00 section 8: float texel probes require explicit highp sampler precision.
    shader.fragmentShader = `precision highp sampler2D;\n${shader.fragmentShader}`;
    boulderShader(shader, maps);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>\ngl_FragColor = vec4( ${probe}, 1.0 );`,
    );
  };
  mat.customProgramCacheKey = (): string => `boulder-probe-${key}-${probe}`;
  return mat;
}

/** An orthographic camera facing straight at `at` along `-facing`. */
function orthoLooking(facing: THREE.Vector3, at: THREE.Vector3, span: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 300);
  const upright = Math.abs(facing.y) < 0.9;
  camera.up.set(0, upright ? 1 : 0, upright ? 0 : -1);
  camera.position.copy(at).addScaledVector(facing, 100);
  camera.lookAt(at);
  camera.updateMatrixWorld();
  return camera;
}

/** Build a plane facing `facing` with baked vertex positions around `origin` (mesh unrotated). */
function orientedPlane(material: THREE.Material, facing: THREE.Vector3, size: number): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(size, size);
  const q = new THREE.Quaternion().setFromUnitVectors(FLAT, facing.clone().normalize());
  geometry.applyQuaternion(q);
  return new THREE.Mesh(geometry, material);
}

/** Render a mesh into floatTarget and read pixel values at given world points on its plane. */
function sampleFloat(mesh: THREE.Mesh, camera: THREE.OrthographicCamera, points: readonly THREE.Vector3[]): THREE.Vector3[] {
  const scene = new THREE.Scene();
  scene.add(mesh);
  renderer.setRenderTarget(floatTarget);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const out = points.map(p => {
    const ndc = p.clone().project(camera);
    const i = Math.floor(((ndc.x + 1) / 2) * SIDE);
    const j = Math.floor(((ndc.y + 1) / 2) * SIDE);
    const px = new Float32Array(4);
    renderer.readRenderTargetPixels(floatTarget, i, j, 1, 1, px);
    return new THREE.Vector3().fromArray(px);
  });
  renderer.setRenderTarget(null);
  mesh.geometry.dispose();
  return out;
}

const expectNear = (got: THREE.Vector3, want: THREE.Vector3): void => {
  expect(got.toArray().map(v => Number(v.toFixed(4)) + 0)).toStrictEqual(want.toArray().map(v => Number(v.toFixed(4)) + 0));
};

test("projects colour isotropically across all six signed faces without vertical stretching", () => {
  const A = new THREE.Vector3(0.2, 0.4, 0.6), B = new THREE.Vector3(0.8, 0.5, 0.3);
  const color = floatTex(2, 2, [A, B, B, A]);
  const normal = floatTex(1, 1, [stored(FLAT)]);
  const maps: BoulderMaps = { color, normal };
  const q = BOULDER_COLOR_TILE / 4;
  const uvs = [[q, q], [-q, q], [q, -q], [-q, -q]] as const;
  const cell = (w: number): number => ((Math.floor((2 * w) / BOULDER_COLOR_TILE) % 2) + 2) % 2;

  const faces: readonly (readonly [THREE.Vector3, (u: number, v: number) => THREE.Vector3])[] = [
    [new THREE.Vector3(1, 0, 0), (u, v): THREE.Vector3 => new THREE.Vector3(0, v, u)],
    [new THREE.Vector3(-1, 0, 0), (u, v): THREE.Vector3 => new THREE.Vector3(0, v, u)],
    [new THREE.Vector3(0, 1, 0), (u, v): THREE.Vector3 => new THREE.Vector3(u, 0, v)],
    [new THREE.Vector3(0, -1, 0), (u, v): THREE.Vector3 => new THREE.Vector3(u, 0, v)],
    [new THREE.Vector3(0, 0, 1), (u, v): THREE.Vector3 => new THREE.Vector3(u, v, 0)],
    [new THREE.Vector3(0, 0, -1), (u, v): THREE.Vector3 => new THREE.Vector3(u, v, 0)],
  ];
  const origin = new THREE.Vector3(0, 0, 0);
  for (const [facing, on] of faces) {
    const mat = probedBoulder(maps, "diffuseColor.rgb", "checker");
    const reads = sampleFloat(
      orientedPlane(mat, facing, BOULDER_COLOR_TILE),
      orthoLooking(facing, origin, BOULDER_COLOR_TILE * 1.25),
      uvs.map(([u, v]) => on(u, v)),
    );
    uvs.forEach(([u, v], k) => {
      const want = (cell(u) + cell(v)) % 2 === 0 ? A : B;
      expectNear(held(reads[k], k, reads.length), want);
    });
    mat.dispose();
  }
  color.dispose();
  normal.dispose();
  expect(errors).toStrictEqual([]);
});

test("applies Golus whiteout normal mapping accurately on all six signed faces and wall-to-crown transitions", () => {
  const color = floatTex(1, 1, [new THREE.Vector3(0.5, 0.5, 0.5)]);
  const normal = floatTex(1, 1, [stored(TILT)]);
  const maps: BoulderMaps = { color, normal };
  const origin = new THREE.Vector3(0, 0, 0);

  // Expected world-space normals for TILT = (0.6, 0, 0.8) on each signed axis face:
  // +/-X: (0.8 * signX, 0, 0.6), +/-Y: (0.6, 0.8 * signY, 0), +/-Z: (0.6, 0, 0.8 * signZ).
  const cases: readonly (readonly [THREE.Vector3, THREE.Vector3])[] = [
    [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0.8, 0, 0.6)],
    [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-0.8, 0, 0.6)],
    [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.6, 0.8, 0)],
    [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0.6, -0.8, 0)],
    [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.6, 0, 0.8)],
    [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.6, 0, -0.8)],
  ];
  for (const [facing, wantWorld] of cases) {
    const cam = orthoLooking(facing, origin, BOULDER_NORMAL_TILE * 1.25);
    const mat = probedBoulder(maps, "normal", "whiteout");
    const reads = sampleFloat(orientedPlane(mat, facing, BOULDER_NORMAL_TILE), cam, [origin]);
    expectNear(held(reads[0], 0, reads.length), wantWorld.clone().transformDirection(cam.matrixWorldInverse));
    mat.dispose();
  }

  // Wall-to-crown 45-degree transition (0, 1, 1).normalize(): equal 0.5 weights on Y and Z planes.
  // Whiteout blend: Y gives (0.6, 0.8*s, s), Z gives (0.6, s, 0.8*s) where s = sqrt(0.5).
  const s = Math.SQRT1_2;
  const diagFacing = new THREE.Vector3(0, s, s);
  const diagWant = new THREE.Vector3(0.6, 0.9 * s, 0.9 * s).normalize();
  const diagCam = orthoLooking(diagFacing, origin, BOULDER_NORMAL_TILE * 1.25);
  const diagMat = probedBoulder(maps, "normal", "whiteout");
  const diagReads = sampleFloat(orientedPlane(diagMat, diagFacing, BOULDER_NORMAL_TILE), diagCam, [origin]);
  expectNear(held(diagReads[0], 0, diagReads.length), diagWant.clone().transformDirection(diagCam.matrixWorldInverse));
  diagMat.dispose();

  color.dispose();
  normal.dispose();
  expect(errors).toStrictEqual([]);
});

/** Measure mean absolute adjacent-pixel luminance step horizontally and vertically in a sub-rect. */
function renderGradients(
  mesh: THREE.Mesh,
  camera: THREE.OrthographicCamera,
  size: number,
): { readonly vert: number; readonly horiz: number; readonly litPixels: number } {
  const rt = new THREE.WebGLRenderTarget(size, size);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(18, 22, 16);
  scene.add(sun, new THREE.HemisphereLight(0xb8c4d8, 0x3b352e, 0.7), mesh);
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const buf = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
  renderer.setRenderTarget(null);
  rt.dispose();

  const lum = (x: number, y: number): number => {
    const i = (y * size + x) * 4;
    return 0.2126 * held(buf[i], i, buf.length) + 0.7152 * held(buf[i + 1], i + 1, buf.length) + 0.0722 * held(buf[i + 2], i + 2, buf.length);
  };
  const alpha = (x: number, y: number): number => held(buf[(y * size + x) * 4 + 3], 0, buf.length);

  let vSum = 0, vCount = 0, hSum = 0, hCount = 0, litPixels = 0;
  for (let y = 8; y < size - 8; y++) {
    for (let x = 8; x < size - 8; x++) {
      if (alpha(x, y) < 250) continue;
      litPixels++;
      if (alpha(x, y + 1) >= 250) { vSum += Math.abs(lum(x, y + 1) - lum(x, y)); vCount++; }
      if (alpha(x + 1, y) >= 250) { hSum += Math.abs(lum(x + 1, y) - lum(x, y)); hCount++; }
    }
  }
  return { vert: vSum / Math.max(1, vCount), horiz: hSum / Math.max(1, hCount), litPixels };
}

test("tall vertical boulder flank along the old oblique null direction preserves vertical detail without stretching", () => {
  // Real giant boulder archetype (boulder_04, ~15u tall) rendered on its steep flank facing
  // (+1, 0, +1) where the prior oblique UV (-0.5, 1, -0.5) lay in the steep face's tangent plane.
  const scans = boulderScans();
  const scan = held(scans[3], 3, scans.length);
  const shape = standTree(scan, 0.52, 0);
  const part = held(treeParts(shape, "test-boulder")[0], 0, 1);
  const mats = boulderMaterials(4);
  const triplanarMat = mats.get(scan.id);
  if (triplanarMat === undefined) throw new Error(`missing material for ${scan.id}`);

  // Compare on the exact same geometry: triplanar material vs prior oblique planar UV projection
  // (u = (px + 0.5*y)*7, v = (pz + 0.5*y)*7) using a high-contrast stripe-free granite checker.
  const triGeo = part.build();
  const steepDir = new THREE.Vector3(1, 0.15, 1).normalize();
  const focus = new THREE.Vector3(0, 6.5, 0);
  const flankCam = orthoLooking(steepDir, focus, 11);
  const triStats = renderGradients(new THREE.Mesh(triGeo, triplanarMat), flankCam, 128);

  // Build the prior oblique UV geometry (exact 1cbdc198 formula in scan metres) with an isotropic
  // 2x2 procedural checker to measure the stretching ratio directly on the steep face.
  const obliqueGeo = triGeo.clone();
  const posAttr = obliqueGeo.getAttribute("position");
  const obUvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i) / shape.k;
    const py = posAttr.getY(i) / shape.k;
    const pz = posAttr.getZ(i) / shape.k;
    obUvs[i * 2] = (px + py * 0.5) * 7;
    obUvs[i * 2 + 1] = (pz + py * 0.5) * 7;
  }
  obliqueGeo.setAttribute("uv", new THREE.BufferAttribute(obUvs, 2));
  const checkerData = new Uint8Array([
    56, 56, 56, 255, 200, 200, 200, 255,
    200, 200, 200, 255, 56, 56, 56, 255,
  ]);
  const checker = new THREE.DataTexture(checkerData, 2, 2, THREE.RGBAFormat);
  checker.magFilter = THREE.NearestFilter;
  checker.minFilter = THREE.NearestFilter;
  checker.wrapS = THREE.RepeatWrapping;
  checker.wrapT = THREE.RepeatWrapping;
  checker.needsUpdate = true;
  const flatNorm = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
  flatNorm.wrapS = THREE.RepeatWrapping;
  flatNorm.wrapT = THREE.RepeatWrapping;
  flatNorm.needsUpdate = true;
  const obliqueMat = new THREE.MeshStandardMaterial({ map: checker, roughness: 0.92, metalness: 0.03 });
  const triCheckerMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.03 });
  triCheckerMat.onBeforeCompile = (shader): void => {
    boulderShader(shader, { color: checker, normal: flatNorm });
  };
  triCheckerMat.customProgramCacheKey = (): string => "boulder-checker-compare";
  // Looking straight at the (+1, +1, +1) steep flank-to-crown slope whose uphill tangent IS the
  // exact oblique null direction (-0.5, 1, -0.5): oblique UVs smear vertically while triplanar stays crisp.
  const stretchedDir = new THREE.Vector3(1, 0.75, 1).normalize();
  const stretchedCam = orthoLooking(stretchedDir, focus, 11);
  const obliqueStats = renderGradients(new THREE.Mesh(obliqueGeo, obliqueMat), stretchedCam, 128);
  const triCheckerStats = renderGradients(new THREE.Mesh(triGeo, triCheckerMat), stretchedCam, 128);
  expect(triCheckerStats.vert / triCheckerStats.horiz).toBeGreaterThan((obliqueStats.vert / obliqueStats.horiz) * 1.4);

  // Measure delivered boulderMaterials on crown view from directly above to verify steep-face
  // surface detail matches crown scale without smearing.
  const crownCam = orthoLooking(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 12, 0), 11);
  const crownStats = renderGradients(new THREE.Mesh(triGeo, triplanarMat), crownCam, 128);

  expect(triStats.litPixels).toBeGreaterThan(4000);
  expect(crownStats.litPixels).toBeGreaterThan(4000);
  const flankRatio = triStats.vert / triStats.horiz;
  expect(flankRatio).toBeGreaterThan(0.7);
  expect(flankRatio).toBeLessThan(1.45);
  expect(triStats.vert).toBeGreaterThan(crownStats.vert * 0.55);

  obliqueGeo.dispose();
  obliqueMat.dispose();
  triCheckerMat.dispose();
  checker.dispose();
  flatNorm.dispose();
  triGeo.dispose();
  for (const m of mats.values()) m.dispose();
  expect(errors).toStrictEqual([]);
});
