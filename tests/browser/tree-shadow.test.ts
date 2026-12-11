/**
 * The sun's shadow map beside a trunk, through the real Game (the operator, 2026-11-28: "its not the
 * centipede shsdow, undwrnesth it. its like a big sqaure shadow?"). The map covers 12 units round the
 * centipede, so a trunk in it can only be a window onto the trunk's own shadow, edged where the map
 * ends, and with the sun's shadow camera inside the wood the trunk's inner face filled 42% of it. The
 * trees cast into it nothing, and what is near the centipede still does.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { newWallHit } from "../../src/tree-shape.js";
import { makeGame } from "./page.js";

/** The share of the sun's shadow map that something was drawn into: a texel not cleared to the far plane's white. */
function drawnShare(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight): number {
  const map = sun.shadow.map;
  if (map === null) throw new Error("the sun has no shadow map");
  const w = map.width, h = map.height, px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(map, 0, 0, w, h, px);
  let drawn = 0;
  for (let k = 0; k < px.length; k += 4) if (!(px[k] === 255 && px[k + 1] === 255 && px[k + 2] === 255 && px[k + 3] === 255)) drawn++;
  return drawn / (w * h);
}

test("beside a trunk with the sun's shadow camera inside its wood, no tree is drawn into the shadow map, and the stones beside the centipede are", () => {
  const probe = makeGame();
  const layout = probe.world.trees.layout, hit = newWallHit();
  const tree = layout.trees.find(t => Math.hypot(t.x, t.z) < 200);
  if (tree === undefined) throw new Error("no start tree");
  // Stand just outside the start tree's bark clearance on the side away from the moonlight key offset
  // so the directional shadow camera sits inside the trunk's wood at height key.y.
  const key = probe.world.sky.keyOffset;
  const ang = Math.atan2(-key.x, -key.z);
  let x = tree.x, z = tree.z;
  for (let r = 0; layout.wall(x, z, false, hit).dist < 2.1; r += 0.25) { x = tree.x + Math.sin(ang) * r; z = tree.z + Math.cos(ang) * r; }
  probe.dispose();
  const g = makeGame(undefined, { x, z, heading: ang + Math.PI / 2 });
  g.cam.el = 0.25; g.cam.dist = 9; g.cam.az = ang;
  // half a second of frames: the camera's target, which the sun follows, eases onto the body's middle
  for (let k = 0; k < 30; k++) g.render(1 / 60);
  const sp = g.world.sun.position, centre = g.bug.centre(new THREE.Vector3());
  expect(Math.hypot(g.cam.target.x - centre.x, g.cam.target.z - centre.z)).toBeLessThan(0.5);
  // the case the operator saw: the sun's shadow camera is inside the trunk's wood
  expect(g.world.trees.layout.woodGap(sp.x, sp.y, sp.z)).toBeLessThan(0);
  // the trees filled 42% of it (measured before the fix); the centipede and stones in the 12 units
  // round it fill about 0.4% to 3%, so the map is still drawn, and holds nothing as large as a tree
  const share = drawnShare(g.renderer, g.world.sun);
  expect(share).toBeLessThan(0.2);
  expect(share).toBeGreaterThan(0.002);
  // every part of every tree takes the shadows of what is near the centipede, and casts none
  const parts: THREE.Mesh[] = [];
  g.scene.traverse(o => { if (o instanceof THREE.Mesh && typeof o.userData["kind"] === "string") parts.push(o); });
  expect(parts.length).toBeGreaterThan(0);
  for (const part of parts) {
    expect(part.castShadow).toBe(false);
    expect(part.receiveShadow).toBe(true);
  }
  g.dispose();
});
