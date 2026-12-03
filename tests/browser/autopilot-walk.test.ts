import { describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;

describe("the autopilot left alone", () => {
  test("walks two minutes keeping every invariant of the gait, the body and the butterflies", () => {
    const g = makeGame();
    // two minutes of its own life from the real start, which at three of its seconds to each wall second
    // is 40 s of frames at 60 a second, each measured once; the head's farthest reach from the start
    // (the origin) is kept, since a tree may turn a healthy walk back towards where it began
    let farthest = 0;
    for (let k = 0; k < Math.round(120 / TEMPO / DT); k++) {
      g.tick(DT);
      farthest = Math.max(farthest, Math.hypot(g.bug.trail.head.x, g.bug.trail.head.z));
    }
    const s = g.bug.stats;
    expect(g.bug.steer.auto).toBe(true);
    expect(s.frames).toBe(2400);
    expect(s.nonFinite).toBe(0);
    expect(s.legInSurface).toBe(0);
    expect(s.stretchOver).toBe(0);
    expect(s.bellyClip).toBe(0);
    // the body keeps off every rock; a foot may touch one but never sink into it
    expect(s.minBodyRock).toBeGreaterThan(0.1);
    expect(s.minFootRock).toBeGreaterThan(0);
    // a forced early step is a rare rescue, not the gait
    expect(s.forcedSteps).toBeLessThanOrEqual(2);
    // it went somewhere: test claim 10baaeb4, upheld, replaced where the head ended with the farthest it got
    expect(farthest).toBeGreaterThan(30);
    for (const b of g.flock.all) {
      expect(b.stats.nonFinite).toBe(0);
      expect(b.stats.bodyHits).toBe(0);
    }
    g.render(1 / 60);
    expect(g.renderer.info.render.calls).toBeGreaterThan(10);
  });
});
