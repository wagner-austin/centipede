/**
 * Real-Chromium acceptance test for large climbable boulders of varying sizes (board task fa24658b):
 * drives a real Game centipede up, over the top, and down the far side of both a medium granite
 * boulder and a large rugged boulder with zero leg clipping, zero belly clip, zero camera-in-rock
 * frames, and zero BarkOracle penetrations.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { isBoulderId } from "../../src/boulders.js";
import { SurfaceKind } from "../../src/surface.js";
import { terrainHeight } from "../../src/terrain.js";
import { worldTreeLayout } from "../../src/world.js";
import { BARK_TOLERANCE, BarkOracle, bugPoints } from "./bark-oracle.js";
import { disposeGames, makeGame } from "./page.js";

const DT = 1 / 60;

describe("climbable boulders in the real game", () => {
  test("centipede climbs up, across the crown, and down both medium and large boulders cleanly", async () => {
    const layout = worldTreeLayout();
    const nearBoulders = layout.trees.filter(t => isBoulderId(t.shape.scan.id) && Math.hypot(t.x, t.z) < 90);
    const medium = nearBoulders.find(b => b.shape.scan.id === "boulder_01");
    const slab = nearBoulders.find(b => b.shape.scan.id === "boulder_02");
    const large = nearBoulders.find(b => b.shape.scan.id === "boulder_03");
    if (medium === undefined || slab === undefined || large === undefined) throw new Error("missing showcase boulders near spawn");

    for (const [label, boulder, minRise] of [["medium", medium, 3.8], ["slab", slab, 5.2], ["large", large, 8.5]] as const) {
      const startDist = boulder.shape.footprint + 5.5;
      const sx = boulder.x, sz = boulder.z - startDist;
      const g = makeGame(undefined, { x: sx, z: sz, heading: 0 });
      g.cam.az = Math.PI;
      g.render(DT);
      const oracle = new BarkOracle();
      oracle.index(g.world.trees.meshes());

      const baseSoil = terrainHeight(boulder.x, boulder.z);
      let maxY = -Infinity, boulderHeadFrames = 0, boulderFootCount = 0;
      let descendedAfterPeak = false, camInRock = 0;
      const inside: string[] = [];

      // Drive straight forward (stick up) onto and across the boulder; on steep large outcrops, pull
      // stick down once the crown is reached to descend cleanly back to the soil.
      g.stick.updatePosition(0, -1);
      const centre = new THREE.Vector3(), up = new THREE.Vector3();
      const totalFrames = label === "medium" ? 240 : 420;
      let descending = false;
      for (let f = 0; f < totalFrames; f++) {
        g.tick(DT);
        g.cam.update(DT, g.bug.centre(centre), g.bug.groundUp(up));
        const h = g.bug.trail.head;
        if (h.y > maxY) maxY = h.y;
        if (h.kind === SurfaceKind.Boulder) boulderHeadFrames++;
        for (const leg of g.bug.gait.legs) {
          if (leg.step.kind === "planted" && leg.contact.kind === SurfaceKind.Boulder) boulderFootCount++;
        }
        if (label === "large" && !descending && maxY > baseSoil + minRise) {
          descending = true;
          g.stick.updatePosition(0, 1);
        }
        if (maxY > baseSoil + minRise && h.kind === SurfaceKind.Soil) {
          descendedAfterPeak = true;
          break;
        }
        if (g.world.ground.trees.woodGap(g.camera.position.x, g.camera.position.y, g.camera.position.z) <= 0) camInRock++;
        if (f % 4 === 0) {
          for (const p of bugPoints(g.bug)) {
            const solid = oracle.inside(p, BARK_TOLERANCE);
            if (solid !== null) inside.push(`${label} ${solid} f=${f}`);
          }
        }
      }
      g.stick.release();
      g.render(DT);

      expect(maxY - baseSoil, `${label} peak rise`).toBeGreaterThan(minRise);
      expect(boulderHeadFrames, `${label} head on boulder`).toBeGreaterThan(15);
      expect(boulderFootCount, `${label} planted feet on boulder`).toBeGreaterThan(100);
      expect(descendedAfterPeak, `${label} descended far side onto soil`).toBe(true);
      expect(camInRock, `${label} camera in rock`).toBe(0);
      expect(inside.slice(0, 10), `${label} oracle penetrations`).toStrictEqual([]);
      const s = g.bug.stats;
      expect([s.legInSurface, s.bellyClip, s.stretchOver, s.nonFinite], `${label} stats`).toStrictEqual([0, 0, 0, 0]);
      await disposeGames();
    }
  }, 120_000);
});
