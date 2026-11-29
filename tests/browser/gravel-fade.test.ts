/**
 * The gravel's fade as WebGL draws it (src/gravel-detail.ts): a stone of the gravel's material, seen
 * from a camera at a known distance across the ground from its centre, covers the pixels of the same
 * stone in a plain material scaled by 1 - smoothstep(10, 24, distance), worked by hand, and none from
 * 24 on. The stone and its mesh stand off the origin, so the centre read is its own.
 */
import * as THREE from "three";
import { afterAll, expect, test } from "vitest";
import { GRAVEL_FAR, gravelMaterial, limitGravel } from "../../src/gravel-detail.js";

const SIDE = 160;
const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas"), preserveDrawingBuffer: true });
renderer.setSize(SIDE, SIDE, false);
afterAll(() => { renderer.dispose(); });

/** How many pixels a stone of radius 2 at (6, 0, 9) in a mesh moved by (-1, 0, 2) covers, seen from across the ground. */
function covered(material: THREE.Material, scale: number, across: number, angle: number): number {
  const scene = new THREE.Scene(), mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), material, 1);
  mesh.position.set(-1, 0, 2);
  mesh.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(6, 0, 9), new THREE.Quaternion(), new THREE.Vector3(2 * scale, 2 * scale, 2 * scale)));
  scene.add(mesh);
  // the stone's centre is (5, 0, 11) in the world; the camera stands `across` from it over the ground, 6 up
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 200);
  camera.position.set(5 + Math.cos(angle) * across, 6, 11 + Math.sin(angle) * across);
  camera.lookAt(5, 0, 11);
  renderer.setClearColor(0x000000, 1);
  renderer.render(scene, camera);
  const gl = renderer.getContext(), px = new Uint8Array(SIDE * SIDE * 4);
  gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, px);
  mesh.geometry.dispose();
  let n = 0;
  for (let k = 0; k < px.length; k += 4) if ((px[k] ?? 0) > 40) n++;
  return n;
}

const white = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => { m.emissive.set(0xffffff); m.color.set(0x000000); return m; };

test("draws each stone at 1 - smoothstep(10, 24) of its size by its distance across the ground from the camera, and none from 24 on", () => {
  const gravel = white(gravelMaterial()), plain = white(new THREE.MeshStandardMaterial());
  // smoothstep(a, b, d) = t^2 (3 - 2t), t = (d - a) / (b - a) clamped to [0, 1]
  const fade = (d: number): number => { const t = Math.min(1, Math.max(0, (d - 10) / 14)); return 1 - t * t * (3 - 2 * t); };
  // 13.4 is the default camera's distance: t = 3.4 / 14, and 1 - t^2 (3 - 2t) = 0.8517
  expect([fade(9), fade(17), fade(24)]).toStrictEqual([1, 0.5, 0]);
  expect(fade(13.4)).toBeCloseTo(0.8517, 4);
  for (const [across, angle] of [[8, 0], [12, 1], [15, 2], [17, 3], [20, 4], [21, 5]] as const) {
    const want = covered(plain, fade(across), across, angle), got = covered(gravel, 1, across, angle);
    expect(want).toBeGreaterThan(30);
    // within the stone's outline: a pixel's width round its edge
    expect(Math.abs(got - want)).toBeLessThanOrEqual(Math.max(6, 0.06 * want));
  }
  for (const across of [24, 30]) expect(covered(gravel, 1, across, 0.5)).toBe(0);
  gravel.dispose(); plain.dispose();
});

test("submits a chunk's gravel whole while the camera is under GRAVEL_FAR from the chunk across the ground, and none from GRAVEL_FAR on, wherever the chunk now stands", () => {
  // a chunk 50 across with its least corner at (100, 200); its five stones' places do not matter here
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), gravelMaterial(), 5), scene = new THREE.Scene();
  mesh.position.set(100, 0, 200);
  // drawn whatever the frustum says, so its hook runs each render and its count is read
  mesh.frustumCulled = false;
  limitGravel(mesh, 50);
  scene.add(mesh);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  const seen = (x: number, z: number): number => {
    camera.position.set(x, 6, z);
    camera.lookAt(x + 1, 0, z);
    renderer.render(scene, camera);
    return mesh.count;
  };
  // off its -x side by 23.5, by exactly GRAVEL_FAR, and by 23.5 again; then off its least corner by 16.98
  // along each axis (24.01 across) and by 16.96 (23.99 across), and off its +z side, inside its x span,
  // by 23.9 and by exactly GRAVEL_FAR
  expect([seen(76.5, 225), seen(100 - GRAVEL_FAR, 225), seen(76.5, 225)]).toStrictEqual([5, 0, 5]);
  expect([seen(100 - 16.98, 200 - 16.98), seen(100 - 16.96, 200 - 16.96)]).toStrictEqual([0, 5]);
  expect([seen(150, 273.9), seen(150, 250 + GRAVEL_FAR)]).toStrictEqual([5, 0]);
  // the chunk moved a world width, as the world's wrap moves it: read where it now stands
  mesh.position.x += 2000;
  expect([seen(76.5, 225), seen(2076.5, 225)]).toStrictEqual([0, 5]);
  mesh.geometry.dispose();
});
