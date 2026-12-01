/**
 * The walk board task 3ad93d0f was filed on, in Chromium through the real Game. On the code published
 * when the task was filed (4e05838) the centipede lived by the wall clock: a game started, its idle
 * clock set to -3.6 so the autopilot took over 3.6 s later than on the default path, and ticked at
 * 1/60 s. A planted foot drifted in under its hip at 198.17 and again at 279.78 of the centipede's own
 * seconds, every knee on the IK circle below the surface, so legInSurface counted, and forcedSteps
 * reached 3.
 *
 * Since 47bd8c5 the centipede lives TEMPO of its own seconds to each wall second, while the idle clock
 * still counts wall seconds and a frame is measured once however many own seconds it lives. So the walk
 * reads the tempo off a probe game and ticks one own step of 1/60 s per frame, each one measured, as the
 * reported walk was. Its idle clock starts so the autopilot takes over on the same frame idle -3.6 gave
 * at 1/60 s, which the case asserts, and it walks to 285 own seconds, past both faults. At tempo 1 that
 * is the reported walk exactly. The file imports nothing a gait since then added, so it runs unchanged
 * against that code and against the fix.
 */
import { expect, test } from "vitest";
import { IDLE_TO_AUTO } from "../../src/game.js";
import { makeGame } from "./page.js";

/** One own step: the reported walk ticked 1/60 s, one of the centipede's own steps, per frame. */
const OWN_DT = 1 / 60;
/** Own seconds walked: past the second fault the task reports, at 279.78. */
const WALK = 285;
/** The idle clock the reported walk began at. */
const REPORTED_IDLE = -3.6;

/**
 * The frame on which an idle clock begun at `start` and advanced `dt` a frame first reaches the
 * autopilot's threshold, by the sum and comparison src/game.ts readControls makes.
 *
 * Args:
 *   start (number): the idle clock before the first frame.
 *   dt (number): the wall seconds each frame adds.
 *
 * Returns:
 *   number: the 1-based frame whose controls first hand the centipede to the autopilot.
 */
function takeoverFrame(start: number, dt: number): number {
  let idle = start, frame = 0;
  do {
    idle = idle + dt;
    frame++;
  } while (idle < IDLE_TO_AUTO);
  return frame;
}

// Upheld claim 136ed2e2: this is the whole historical route, not a host wall-time benchmark.
test("begun 3.6 s late, the autopilot walks past both reported faults with no leg in the ground and few forced steps", { timeout: 0 }, () => {
  const probe = makeGame();
  probe.tick(OWN_DT);
  const tempo = Math.round(probe.bug.t / OWN_DT);
  const dt = OWN_DT / tempo;
  // the frame idle -3.6 hands over on at 1/60 s, and a start half a frame inside it at this frame's
  // length, so the float sum lands on that same frame
  const frame = takeoverFrame(REPORTED_IDLE, OWN_DT);
  const g = makeGame();
  g.idle = IDLE_TO_AUTO - (frame - 0.5) * dt;
  let ticks = 0, handedOver = 0;
  while (g.bug.t < WALK) {
    const before = g.bug.t;
    g.tick(dt);
    // A stalled or invalid clock must fail here rather than prevent the end assertions forever.
    expect(Number.isFinite(g.bug.t)).toBe(true);
    expect(g.bug.t).toBeGreaterThan(before);
    ticks++;
    if (handedOver === 0 && g.bug.steer.auto) handedOver = ticks;
  }
  const s = g.bug.stats;
  expect(handedOver).toBe(frame);
  expect(g.bug.t).toBeCloseTo(ticks * OWN_DT, 9);
  expect(g.bug.steer.auto).toBe(true);
  expect(s.legInSurface).toBe(0);
  expect(s.stretchOver).toBe(0);
  expect(s.nonFinite).toBe(0);
  // a forced early step is a rare rescue, as the two-minute walk of scenarios.test.ts holds it: at most
  // 2 in 120 of its seconds, so 4 in these 285
  expect(s.forcedSteps).toBeLessThanOrEqual(4);
});
