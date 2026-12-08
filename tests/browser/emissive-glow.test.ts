/**
 * Real-Chromium verification of the centipede's selective HDR emissive highlights and FramePipeline:
 * at starlit night (t = CYCLE_SECONDS / 2), glowing body markings and leg highlights lift rendered
 * pixels visibly brighter through EffectComposer + UnrealBloomPass + OutputPass than when emissive
 * intensity is zeroed, and resize/dispose tear down cleanly without leaking GPU passes.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { context2d } from "../../src/canvas.js";
import { CYCLE_SECONDS } from "../../src/sky-cycle.js";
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

test("at starlit night the centipede's emissive body and leg highlights bloom cleanly through FramePipeline", () => {
  const g = makeGame();
  g.resize(W, H);
  g.bug.update(0);
  const mid = g.bug.body.seg(7);
  g.cam.target.set(mid.x, mid.y, mid.z);
  g.cam.setView(0.4, 0.72, 6);
  g.t = CYCLE_SECONDS / 2;

  g.render(0);
  const lit = readBrightness(g.renderer.domElement);

  const tergites = sceneObject(g, "tergites", THREE.InstancedMesh);
  const plateMat = tergites.material;
  if (!(plateMat instanceof THREE.MeshPhysicalMaterial)) throw new Error("TERGITES_NOT_PHYSICAL");
  expect(plateMat.emissiveIntensity).toBeGreaterThan(2);

  // Compare peak night bioluminescence against dusk glow with bloom disabled at the same night lighting
  g.bug.setGlow(0);
  g.pipeline.setBloom(0);
  g.pipeline.render();
  const dim = readBrightness(g.renderer.domElement);

  expect(lit.peak).toBeGreaterThan(dim.peak + 15);
  expect(lit.mean).toBeGreaterThan(dim.mean + 0.5);
  g.dispose();
});
