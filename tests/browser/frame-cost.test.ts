/**
 * What a walking frame costs, on a real game in Chromium (board task a77014ca). The operator reported
 * frame drops whenever he walked. On main at 47bda65 (repo centipede) every swinging leg reran the full
 * foothold search each of the three own steps a frame lives, and the rock push-offs looped over every
 * obstacle in the world. This case counts what the time went on: the ground's surface reads, which every
 * pose of a judged leg, every spot and every drawn leg makes. It is counted, not timed: a case that
 * timed the walk was removed under test claim 50549b92 (board task efb1203f).
 *
 * The same walk runs twice on one run and one world: down today's path, and down the 47bda65 path
 * (old-path.ts). Today's makes at most half the reference's surface reads a frame. A swing still lands
 * where the full search at touchdown puts it, so the walk steps as the reference does: the same forced
 * steps and missed footholds, and no leg in the ground, stretched past its reach or off the numbers.
 * Measured on main's world at 47bda65 itself, that walk made 6880.0 reads a frame and ended with 1 forced
 * step and 18 missed footholds; a world with trees in it walks differently, which is why the reference
 * is measured beside it and not written down.
 */
import { expect, test } from "vitest";
import { takeOldPath } from "./old-path.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing. */
const FRAMES = 1200;

/** One walk: its surface reads a frame, and its step counts as the stats keep them. */
interface Walked {
  readonly reads: number;
  readonly steps: readonly number[];
}

/** The walk at full stick, down today's path or the 47bda65 one. */
function walk(path: "now" | "47bda65"): Walked {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  if (path === "47bda65") takeOldPath(g.bug);
  const ground = g.bug.body.ground, surface = ground.surface.bind(ground);
  let reads = 0;
  ground.surface = (x: number, z: number): number => { reads++; return surface(x, z); };
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < FRAMES; k++) g.tick(DT);
  expect(g.bug.t).toBeCloseTo(66, 9);
  const s = g.bug.stats;
  return { reads: reads / FRAMES, steps: [s.forcedSteps, s.missedFootholds, s.legInSurface, s.stretchOver, s.nonFinite] };
}

test("a walking frame reads the ground no more than half as often as down the 47bda65 path, and the walk steps as it did", () => {
  const now = walk("now"), old = walk("47bda65");
  expect(now.reads).toBeLessThanOrEqual(old.reads / 2);
  expect(now.steps).toStrictEqual(old.steps);
  expect(now.steps.slice(2)).toStrictEqual([0, 0, 0]);
});
