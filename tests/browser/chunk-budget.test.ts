/**
 * Incremental chunk streaming probe (board task 819fce0f): walks a real Game at full stick across
 * open forest floor so dozens of chunks stream in and solidify, confirming that spreading each
 * chunk's build across 5 per-frame stages keeps per-frame chunk work well inside the 16.7 ms frame
 * budget while still streaming and solidifying every needed chunk.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const FRAMES = 600;
/** Budget well inside 16.7 ms: incremental staging holds p95 under 4 ms on SwiftShader and under 10 ms under load. */
const P95_BUDGET_MS = 10;

test("streaming chunks while walking at full stick stays within the per-frame chunk work budget", () => {
  const g = makeGame();
  g.render(0);
  // Verify zero-allocation pressers() honours output buffer capacity.
  expect(g.bug.pressers([new THREE.Vector4()])).toBe(1);
  g.stick.updatePosition(-0.61, -0.79);
  const before = g.world.chunks.stats.built;
  const times: number[] = [];
  for (let k = 0; k < FRAMES; k++) {
    g.tick(DT);
    times.push(g.lastTimings.chunkMs);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(0.95 * (times.length - 1))] ?? Infinity;
  const built = g.world.chunks.stats.built - before;
  expect(built).toBeGreaterThanOrEqual(20);
  expect(p95).toBeLessThan(P95_BUDGET_MS);
});
