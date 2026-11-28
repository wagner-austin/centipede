/**
 * What a walking frame costs, on a real game in Chromium (board task a77014ca). The operator reported
 * frame drops whenever he walked. On main at 47bda65 (repo centipede) a walk at full stick spent 17.81
 * ms of simulation a frame on ziggurat, 7.08 of them in the foothold search every swinging leg reran
 * each of the three own steps a frame lives, and the rock push-offs looped over every obstacle in the
 * world. Wall time on a shared machine is not reproducible, so this case counts what the time went on:
 * the ground's surface reads, which every pose of a judged leg, every spot and every drawn leg makes.
 *
 * Measured by this walk itself, at 47bda65: 6880.0 surface reads a frame. A frame here may make half
 * of that at most. The same walk at 47bda65 ended with 1 forced step, 18 missed footholds and no leg in
 * the ground or stretched past its reach; feet land where the full search puts them as before, so this
 * walk ends with those same counts.
 */
import { expect, test } from "vitest";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing. */
const FRAMES = 1200;
/** Surface reads a frame on this walk at 47bda65, measured. */
const MAIN_READS = 6880.0;

test("a walking frame reads the ground no more than half as often as at 47bda65, and the walk steps as it did", () => {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  const ground = g.bug.body.ground, surface = ground.surface.bind(ground);
  let reads = 0;
  ground.surface = (x: number, z: number): number => { reads++; return surface(x, z); };
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < FRAMES; k++) g.tick(DT);
  expect(reads / FRAMES).toBeLessThanOrEqual(MAIN_READS / 2);
  const s = g.bug.stats;
  expect(g.bug.t).toBeCloseTo(66, 9);
  expect([s.forcedSteps, s.missedFootholds, s.legInSurface, s.stretchOver, s.nonFinite]).toStrictEqual([1, 18, 0, 0, 0]);
});
