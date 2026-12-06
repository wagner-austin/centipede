/**
 * The fixed-seed, fixed-route views for the operator's review (docs/plans/trees.md, stage one): the
 * game's own start and each fixed route's start in the world of WORLD_SEED, the autopilot walking it
 * for two of its own seconds, seen at the centipede's own height (the camera at its lowest, close in)
 * looking ahead and back, the frames written to .scratch/tree-views/ as PNG. What each view must hold
 * is checked: bark is drawn at the start and on every route beside a tree and none on the open floor,
 * and the frame is not blank.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { TEMPO } from "../../src/centipede.js";
import { MIN_DIST } from "../../src/camera.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START } from "../../src/start.js";
import { makeGame } from "./page.js";

/**
 * The camera at the centipede's height: 0.04 up from level and 10 units back, so 0.4 above the body (3
 * mm at 0.75 cm a unit) with the body small in the frame and the bark beyond it filling the view (3 back,
 * its legs filled the frame).
 */
const EYE = { el: 0.04, dist: 10 };

const VIEWS = new Map([["start", ORIGIN_START], ...ROUTES]);

describe("the fixed routes at the centipede's height", () => {
  test.each([...VIEWS.keys()])("%s shows bark where it stands by a tree, and writes its views", async name => {
    const start = VIEWS.get(name);
    if (start === undefined) throw new Error(`no ${name} route`);
    const g = makeGame(undefined, start);
    g.idle = 10;
    for (let k = 0; k < Math.round(2 / TEMPO * 60); k++) g.tick(1 / 60);
    // bark drawn before its textures are in is black, so the views wait for them
    await g.world.barkLoaded;
    expect(EYE.dist).toBeGreaterThan(MIN_DIST);
    let bark = 0;
    // on between the two saplings flank the bisector (~±72 deg), so also look sideways toward them
    const angles: readonly (readonly [string, number])[] = name === "between"
      ? [["ahead", Math.PI], ["back", 0], ["side", -Math.PI / 2]]
      : [["ahead", Math.PI], ["back", 0]];
    for (const [view, turn] of angles) {
      g.cam.el = EYE.el;
      g.cam.dist = EYE.dist;
      g.cam.az = g.bug.trail.heading + turn;
      const drawn = new Set<THREE.Mesh>();
      for (const m of g.world.trees.meshes()) m.onBeforeRender = (): void => { drawn.add(m); };
      for (let k = 0; k < 30; k++) g.render(1 / 60);
      drawn.clear();
      g.render(1 / 60);
      bark += drawn.size;
      const png = g.renderer.domElement.toDataURL("image/png");
      // a blank frame encodes to a few hundred bytes; a view of the floor and trees to many thousands
      expect(png.length).toBeGreaterThan(20_000);
      // vitest resolves the path from the project's root
      await commands.writeFile(`.scratch/tree-views/${name}-${view}.png`, png.slice(png.indexOf(",") + 1), "base64");
    }
    if (name === "open") expect(bark).toBe(0); else expect(bark).toBeGreaterThan(0);
  }, 120_000);
});
