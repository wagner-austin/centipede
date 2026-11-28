/**
 * The walk board task 3ad93d0f was filed on, in Chromium through the real Game: start a game, set its
 * idle clock to -3.6 so the autopilot takes over 3.6 s later than on the default path, and tick it at
 * 1/60 s. On the code published when the task was filed (4e05838), a planted foot drifted in under its
 * hip at 198.17 and again at 279.78 of the centipede's own seconds, every knee on the IK circle below the
 * surface, so legInSurface counted, and forcedSteps reached 3. The walk runs by the centipede's own
 * clock to 285 of its seconds, past both, so it reads the same at any tempo; it imports nothing a gait
 * since then added, so this one file runs unchanged against that code and against the fix.
 */
import { expect, test } from "vitest";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Own seconds walked: past the second fault the task reports, at 279.78. */
const WALK = 285;

test("begun 3.6 s late, the autopilot walks past both reported faults with no leg in the ground and few forced steps", () => {
  const g = makeGame();
  g.idle = -3.6;
  while (g.bug.t < WALK) g.tick(DT);
  const s = g.bug.stats;
  expect(g.bug.steer.auto).toBe(true);
  expect(s.legInSurface).toBe(0);
  expect(s.stretchOver).toBe(0);
  expect(s.nonFinite).toBe(0);
  // a forced early step is a rare rescue, as the two-minute walk of scenarios.test.ts holds it: at most
  // 2 in 120 of its seconds, so 4 in these 285
  expect(s.forcedSteps).toBeLessThanOrEqual(4);
});
