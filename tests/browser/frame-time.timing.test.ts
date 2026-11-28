/**
 * What walking costs the centipede's simulation a frame, timed in Chromium against the 47bda65 path
 * on the same run (board task a77014ca). The operator reported frame drops whenever he walked. At
 * 47bda65 (repo centipede) every swinging leg reran the full foothold search on each own step, the
 * rock push-offs looped over every obstacle in the world, and the flank tube's normals were averaged
 * over every one of its triangles; now a swing searches at lift-off and at touchdown only
 * (swing-search.test.ts), the push-offs read the obstacles near the body, and the flank's normals come
 * from its own grid.
 *
 * The reference walk runs today's code down the 47bda65 path: before each own step every swinging
 * leg's step is replaced by a copy, so the aim stored for it is gone and the step runs the full
 * search, as 47bda65's swing did; the push-offs run today's methods over every obstacle in the world,
 * which is 47bda65's loop; and each frame the flank's normals are averaged over its triangles by
 * three's computeVertexNormals, as 47bda65's writeBody did. Both walks are the same 1200 frames at full
 * stick, each frame timed over Centipede.update, the animal's simulation and posing, which the world's
 * chunk streaming (board task 819fce0f) is not part of.
 *
 * The two are timed in turn on one run, so the machine's load falls on both. A walk is judged by its
 * median frame and a pair by the ratio of the two medians, so a stall from another process moves
 * neither. After one pair to warm the browser's compiler, the median of five pairs' ratios must be at
 * most a half, so one pair disturbed throughout cannot decide it either.
 *
 * It runs under vitest.timing.config.ts, with no coverage and outside the mutation step, whose
 * instrumentation of the changed source would be timed instead of the code the phone runs.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing. */
const FRAMES = 1200;
/** Pairs of walks judged, after the first, which only warms the compiler. */
const PAIRS = 5;

const median = (xs: readonly number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b), at = sorted[Math.floor(sorted.length / 2)];
  if (at === undefined) throw new Error("FRAME_TIME_EMPTY: no frames were timed");
  return at;
};

/** The median milliseconds of Centipede.update a frame over the walk, down today's path or the 47bda65 one. */
function walk(path: "now" | "47bda65"): number {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  const bug = g.bug, gait = bug.gait, body = bug.body, core = g.scene.getObjectByName("core");
  if (!(core instanceof THREE.Mesh)) throw new Error("FRAME_TIME_NO_CORE: the scene holds no mesh named core");
  const geometry: THREE.BufferGeometry = core.geometry;
  if (path === "47bda65") {
    const step = gait.update.bind(gait);
    gait.update = (...args: Parameters<typeof step>): void => {
      for (const leg of gait.legs) if (leg.step.kind === "swinging") leg.step = { ...leg.step };
      step(...args);
    };
    const off = body.offRocks, within = body.offRocksWithin, everyObstacle = { nearRocks: body.rocks };
    body.offRocks = (p): void => off.call(everyObstacle, p);
    body.offRocksWithin = (p, hip, reach): void => within.call(everyObstacle, p, hip, reach);
  }
  const update = bug.update.bind(bug), frames: number[] = [];
  bug.update = (wallDt: number): void => {
    const t = performance.now();
    update(wallDt);
    if (path === "47bda65") geometry.computeVertexNormals();
    frames.push(performance.now() - t);
  };
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < FRAMES; k++) g.tick(DT);
  expect(frames).toHaveLength(FRAMES);
  return median(frames);
}

test("a walking frame costs the centipede at most half what the 47bda65 path costs it on the same run", () => {
  walk("now");
  walk("47bda65");
  const ratios = Array.from({ length: PAIRS }, () => walk("now") / walk("47bda65"));
  expect(median(ratios)).toBeLessThanOrEqual(0.5);
}, 900_000);
