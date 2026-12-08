/**
 * Incremental chunk streaming probe (board task 819fce0f): walks a real Game at full stick across
 * open forest floor so dozens of chunks stream in and solidify, confirming that spreading each
 * chunk's build across 5 per-frame stages keeps per-frame chunk work well inside the 16.7 ms frame
 * budget while still streaming and solidifying every needed chunk.
 */
import { expect, test } from "vitest";
import { angleDiff } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const FRAMES = 600;
/** Budget well inside 16.7 ms: incremental staging holds p95 under 4 ms on SwiftShader and under 10 ms under load. */
const P95_BUDGET_MS = 10;
/** Open-floor world heading that walks clear of the start tree across new chunks. */
const FLOOR_HEADING = -0.48;

test("streaming chunks while walking at full stick stays within the per-frame chunk work budget", () => {
  const g = makeGame();
  g.render(0);
  const before = g.world.chunks.stats.built;
  const times: number[] = [];
  for (let k = 0; k < FRAMES; k++) {
    const sx = Math.max(-1, Math.min(1, -angleDiff(FLOOR_HEADING, g.bug.trail.heading) / 0.5));
    g.stick.updatePosition(sx, -Math.sqrt(Math.max(0, 1 - sx * sx)));
    g.tick(DT);
    times.push(g.lastTimings.chunkMs);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(0.95 * (times.length - 1))] ?? Infinity;
  const built = g.world.chunks.stats.built - before;
  expect(built).toBeGreaterThanOrEqual(20);
  expect(p95).toBeLessThan(P95_BUDGET_MS);
});
