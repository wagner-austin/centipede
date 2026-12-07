/**
 * Deferred intermediate sub-step swing arcs (board task fff7b690): Centipede.advance splits a frame
 * into TEMPO sub-steps (4 at 1/60 s) and defers the unseen swing arc placement on intermediate
 * sub-steps while running spotAt every sub-step and materializing any swing that could finish via
 * Gait.catchUpSwings before the trail advances. Verifies bit-for-bit parity of feet, contacts, step
 * states and stats against every-sub-step arcs on both floor and trunk-climbing walks, and verifies
 * that omitting catchUpSwings diverges when a swing ends with no foothold.
 */
import { describe, expect, test } from "vitest";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START, type StartPose } from "../../src/start.js";
import { makeGame, releaseGame } from "./page.js";

const DT = 1 / 60;

/** Run `fast` (deferred intermediate arcs) beside `ref` (every-sub-step arcs) and check exact parity. */
function compareWalk(start: StartPose, frames: number, stickX: number, stickY: number): { missed: number; forced: number; climbed: number } {
  const fast = makeGame(undefined, start);
  const ref = makeGame(undefined, start);
  const origUpdate = ref.bug.gait.update.bind(ref.bug.gait);
  ref.bug.gait.update = (dt, phi, dPhi, v, S, D, stats): void => {
    origUpdate(dt, phi, dPhi, v, S, D, stats, false);
  };
  fast.stick.updatePosition(stickX, stickY);
  ref.stick.updatePosition(stickX, stickY);
  fast.render(0);
  ref.render(0);
  let climbed = 0;
  for (let f = 0; f < frames; f++) {
    fast.tick(DT);
    ref.tick(DT);
    if (fast.bug.trail.head.y > 2) climbed++;
    expect(fast.bug.trail.head.x).toBe(ref.bug.trail.head.x);
    expect(fast.bug.trail.head.y).toBe(ref.bug.trail.head.y);
    expect(fast.bug.trail.head.z).toBe(ref.bug.trail.head.z);
    for (let i = 0; i < fast.bug.gait.legs.length; i++) {
      const a = fast.bug.gait.legs[i], b = ref.bug.gait.legs[i];
      if (!a || !b) throw new Error(`missing leg ${String(i)}`);
      expect(a.foot.distanceTo(b.foot)).toBe(0);
      expect(a.step.kind).toBe(b.step.kind);
      expect(a.contact.kind).toBe(b.contact.kind);
      expect([a.contact.nx, a.contact.ny, a.contact.nz]).toStrictEqual([b.contact.nx, b.contact.ny, b.contact.nz]);
    }
  }
  const missed = fast.bug.stats.missedFootholds;
  const forced = fast.bug.stats.forcedSteps;
  expect(missed).toBe(ref.bug.stats.missedFootholds);
  expect(forced).toBe(ref.bug.stats.forcedSteps);
  releaseGame(fast);
  releaseGame(ref);
  return { missed, forced, climbed };
}

/** Run `g` with catchUpSwings disabled beside `ref` and return peak foot/lift divergence across all frames. */
function maxDivergenceWithoutCatchUp(start: StartPose, frames: number, stickX: number, stickY: number): number {
  const broken = makeGame(undefined, start);
  const ref = makeGame(undefined, start);
  broken.bug.gait.catchUpSwings = (): void => { /* intentionally skipped */ };
  const origUpdate = ref.bug.gait.update.bind(ref.bug.gait);
  ref.bug.gait.update = (dt, phi, dPhi, v, S, D, stats): void => {
    origUpdate(dt, phi, dPhi, v, S, D, stats, false);
  };
  broken.stick.updatePosition(stickX, stickY);
  ref.stick.updatePosition(stickX, stickY);
  broken.render(0);
  ref.render(0);
  let maxDiff = 0;
  for (let f = 0; f < frames; f++) {
    broken.tick(DT);
    ref.tick(DT);
    for (let i = 0; i < broken.bug.gait.legs.length; i++) {
      const a = broken.bug.gait.legs[i], b = ref.bug.gait.legs[i];
      if (!a || !b) continue;
      maxDiff = Math.max(maxDiff, a.foot.distanceTo(b.foot), a.lift.distanceTo(b.lift));
    }
  }
  releaseGame(broken);
  releaseGame(ref);
  return maxDiff;
}

describe("deferred intermediate swing arcs", () => {
  test("match every-sub-step arcs bit for bit across floor and climbing walks with reswings", () => {
    const floor = compareWalk(ORIGIN_START, 180, -0.61, -0.79);
    expect(floor.climbed).toBe(0);

    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("no foot route");
    const climb = compareWalk(foot, 320, 0, -1);
    expect(climb.missed).toBeGreaterThan(0);

    // Omitting catchUpSwings skips materializing leg.foot before reswings, so feet/lifts diverge mid-walk
    expect(maxDivergenceWithoutCatchUp(foot, 320, 0, -1)).toBeGreaterThan(0);
  });
});
