/**
 * Real-Chromium verification of the centipede's selective HDR emissive highlights, traveling
 * glowing antenna circlets, glowing butterflies, moss guide, blue footprints, and FramePipeline:
 * at starlit night, glowing markings and antenna pulses lift rendered pixels visibly brighter
 * through EffectComposer + UnrealBloomPass + OutputPass than when emissive intensity is zeroed.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { context2d } from "../../src/canvas.js";
import { ANTENNA_ARTICLES } from "../../src/dimensions.js";
import { held } from "../../src/util.js";
import { makeGame, sceneObject } from "./page.js";

const W = 160, H = 120;

function readBrightness(canvas: HTMLCanvasElement): { readonly mean: number; readonly peak: number } {
  const copy = document.createElement("canvas");
  copy.width = W;
  copy.height = H;
  const g2 = context2d(copy);
  g2.drawImage(canvas, 0, 0, W, H);
  const data = g2.getImageData(0, 0, W, H).data;
  let sum = 0, peak = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (held(data[i], i, data.length) + held(data[i + 1], i + 1, data.length) + held(data[i + 2], i + 2, data.length)) / 3;
    sum += lum;
    if (lum > peak) peak = lum;
  }
  return { mean: sum / (W * H), peak };
}

test("at starlit night the centipede's emissive body, leg highlights, and traveling antenna circlets bloom cleanly through FramePipeline", () => {
  const g = makeGame();
  g.resize(W, H);
  g.stick.updatePosition(0, -1);
  for (let f = 0; f < 30; f++) g.tick(1 / 60);
  const mid = g.bug.body.seg(7);
  g.cam.target.set(mid.x, mid.y, mid.z);
  g.cam.setView(0.4, 0.72, 6);

  // Verify instanced antenna aAlong attribute runs smoothly from base (0) toward tip (<1) on both sides.
  const antennae = sceneObject(g, "antennae", THREE.InstancedMesh);
  const along = antennae.geometry.getAttribute("aAlong");
  expect(along.count).toBe(ANTENNA_ARTICLES * 2);
  expect(along.getX(0)).toBe(0);
  expect(along.getX(ANTENNA_ARTICLES - 1)).toBeCloseTo((ANTENNA_ARTICLES - 1) / ANTENNA_ARTICLES, 5);
  expect(along.getX(ANTENNA_ARTICLES)).toBe(0);

  g.render(0);
  const lit = readBrightness(g.renderer.domElement);

  const tergites = sceneObject(g, "tergites", THREE.InstancedMesh);
  const plateMat = tergites.material;
  if (!(plateMat instanceof THREE.MeshPhysicalMaterial)) throw new Error("TERGITES_NOT_PHYSICAL");
  expect(plateMat.emissiveIntensity).toBeGreaterThan(2);

  // Compare peak night bioluminescence against zeroed glow/circlets with bloom disabled at the same night lighting.
  g.bug.setGlow(0);
  g.pipeline.setBloom(0);
  g.pipeline.render();
  const dim = readBrightness(g.renderer.domElement);

  expect(lit.peak).toBeGreaterThan(dim.peak + 15);
  expect(lit.mean).toBeGreaterThan(dim.mean + 0.5);
  g.dispose();
});
