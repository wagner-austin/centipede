/**
 * The textured body, rendered: a fresh game's centipede drawn from a fixed camera close over the
 * middle of its back, with the sun, exposure and pixel ratio held, and read back off the canvas.
 * Over the pixels the back plates cover (the body mask: where hiding the plates changes the picture),
 * the body differs from the same frame drawn with the plates' material as 917fdeb made it, and taking
 * away the cuticle normal map, or putting a flat roughness of the map's own mean in place of the
 * roughness map, each changes it, so both reach the screen. The colour map is the 917fdeb one.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { canvasTexture, context2d } from "../../src/canvas.js";
import type { Game } from "../../src/game.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";
import { referencePlateCanvas } from "./reference-plate.js";

const W = 320, H = 240;

/** The game's picture of its centipede's back, from a fixed camera, light, exposure and pixel ratio. */
interface Shot {
  readonly g: Game;
  readonly camera: THREE.PerspectiveCamera;
  /** The back plates, as the scene holds them. */
  readonly tergites: THREE.InstancedMesh;
  readonly plates: THREE.MeshPhysicalMaterial;
}

function shot(): Shot {
  const g = makeGame(), r = g.renderer;
  r.setPixelRatio(1);
  r.setSize(W, H);
  r.toneMappingExposure = 1.05;
  // drawn where it starts, no time passing, so the pose is fixed
  g.bug.update(0);
  const mid = g.bug.body.seg(7), target = new THREE.Vector3(mid.x, mid.y, mid.z);
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.03, 50);
  camera.position.set(mid.x + 0.35, mid.y + 0.75, mid.z - 0.25);
  camera.lookAt(target);
  g.world.place(camera, target);
  g.world.sun.position.set(target.x + 4.5, target.y + 7, target.z + 3.5);
  g.world.sun.target.position.copy(target);
  g.world.sun.target.updateMatrixWorld();
  const tergites = g.scene.getObjectByName("tergites");
  if (!(tergites instanceof THREE.InstancedMesh)) throw new Error("NO_TERGITES: the scene holds no instanced mesh named tergites");
  const plates = tergites.material;
  if (!(plates instanceof THREE.MeshPhysicalMaterial)) throw new Error("PLATES_NOT_PHYSICAL");
  return { g, camera, tergites, plates };
}

/** Draw the shot and read its pixels back, RGBA. */
function pixels(s: Shot): Uint8ClampedArray {
  s.g.renderer.render(s.g.scene, s.camera);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g2 = context2d(c);
  g2.drawImage(s.g.renderer.domElement, 0, 0, W, H);
  return g2.getImageData(0, 0, W, H).data;
}

/** The mean difference of two pictures' red, green and blue over the masked pixels, in levels of 255. */
function meanDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, mask: readonly number[]): number {
  let sum = 0;
  for (const p of mask) for (let c = 0; c < 3; c++) sum += Math.abs(held(a[4 * p + c], 4 * p + c, a.length) - held(b[4 * p + c], 4 * p + c, b.length));
  return sum / (3 * mask.length);
}

/** The pixels the back plates cover: those that hiding the plates changes. */
function bodyMask(s: Shot): number[] {
  const seen = pixels(s);
  s.tergites.visible = false;
  const without = pixels(s);
  s.tergites.visible = true;
  const mask: number[] = [];
  for (let p = 0; p < W * H; p++) if ([0, 1, 2].some(c => held(seen[4 * p + c], 4 * p + c, seen.length) !== held(without[4 * p + c], 4 * p + c, without.length))) mask.push(p);
  return mask;
}

/** Change the plates' material, draw, and put it back. */
function drawnWith(s: Shot, change: (m: THREE.MeshPhysicalMaterial) => void): Uint8ClampedArray {
  const m = s.plates, saved = { normalMap: m.normalMap, roughnessMap: m.roughnessMap, roughness: m.roughness, bumpMap: m.bumpMap, bumpScale: m.bumpScale };
  change(m);
  m.needsUpdate = true;
  const out = pixels(s);
  Object.assign(m, saved);
  m.needsUpdate = true;
  return out;
}

/** The mean of the roughness map's green, 0 to 1. */
function meanGreen(t: THREE.Texture): number {
  const img: unknown = t.image;
  if (!(img instanceof HTMLCanvasElement)) throw new Error("ROUGHNESS_NOT_CANVAS");
  const d = context2d(img).getImageData(0, 0, img.width, img.height).data;
  let sum = 0;
  for (let k = 1; k < d.length; k += 4) sum += held(d[k], k, d.length);
  return sum / (255 * d.length / 4);
}

describe("the textured back", () => {
  test("drawn twice the same, differs from 917fdeb's plates, and changes without the normal map or with a flat roughness", () => {
    const s = shot(), mask = bodyMask(s);
    // the back fills a good share of the frame
    expect(mask.length).toBeGreaterThan(0.05 * W * H);
    const now = pixels(s);
    expect(meanDiff(now, pixels(s), mask)).toBe(0);
    const old = drawnWith(s, m => {
      m.normalMap = null; m.roughnessMap = null; m.roughness = 0.42;
      m.bumpMap = canvasTexture(referencePlateCanvas(11, false), false); m.bumpScale = 0.6;
    });
    const roughness = s.plates.roughnessMap;
    if (roughness === null) throw new Error("NO_ROUGHNESS_MAP");
    const flat = meanGreen(roughness);
    const noNormal = drawnWith(s, m => { m.normalMap = null; });
    const flatRough = drawnWith(s, m => { m.roughnessMap = null; m.roughness = flat; });
    // drawn twice the frame is the same to the level, so any mean difference is the material's. Measured
    // on Chromium on 2026-11-28 over 62641 pixels: 6.92 levels from 917fdeb's plates, 6.79 without the
    // normal map, 0.34 with a flat roughness; the bounds sit well under each and above a redraw's zero
    expect(meanDiff(now, old, mask)).toBeGreaterThan(3);
    expect(meanDiff(now, noNormal, mask)).toBeGreaterThan(3);
    expect(meanDiff(now, flatRough, mask)).toBeGreaterThan(0.2);
  });

  test("keeps 917fdeb's colour map, pixel for pixel, with no bump map", () => {
    const s = shot(), map = s.plates.map;
    if (map === null) throw new Error("NO_COLOUR_MAP");
    const img: unknown = map.image;
    if (!(img instanceof HTMLCanvasElement)) throw new Error("COLOUR_NOT_CANVAS");
    const ref = context2d(referencePlateCanvas(11, true)).getImageData(0, 0, 256, 256).data;
    const got = context2d(img).getImageData(0, 0, img.width, img.height).data;
    // counted, so a failure reports at once rather than diffing every byte
    let differ = Math.abs(got.length - ref.length);
    for (let i = 0; i < Math.min(got.length, ref.length); i++) if (held(got[i], i, got.length) !== held(ref[i], i, ref.length)) differ++;
    expect(differ).toBe(0);
    expect(s.plates.bumpMap).toBe(null);
    expect(s.plates.normalMap).not.toBe(null);
  });
});
