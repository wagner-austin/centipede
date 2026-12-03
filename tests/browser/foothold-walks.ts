/**
 * The four-minute walks formerly in footholds.test.ts, shared by eight independently scheduled files.
 * The autopilot begins a quarter second apart over its first six seconds, and 2.9 s late. On these
 * walks d343145 put a leg in the ground (4.25 s late), stretched one past its reach (5.25 s late), and
 * forced 7 to 9 early steps on five more (0, 0.5, 2.25, 2.75 and 4.75 s late).
 */
import { expect } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import type { Game } from "../../src/game.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Run for this many of the centipede's own seconds, TEMPO of which pass in each second of the wall clock. */
const live = (g: Game, own: number): void => { for (let k = 0; k < Math.round(own / TEMPO / DT); k++) g.tick(DT); };

/**
 * Walk from this offset, in seconds, and check the original foothold contract. Begun at different
 * moments the walk takes different paths past different rocks; the default set a foot down in under
 * its hip beside a hugged boulder 133 of its seconds in, its knee forced 0.16 into the stone beyond,
 * before landings were judged by the leg drawn on them.
 */
export function footholdWalk(idle: number): void {
  const g = makeGame();
  g.idle = idle;
  live(g, 240);
  const s = g.bug.stats;
  expect(g.bug.steer.auto).toBe(true);
  expect(s.legInSurface).toBe(0);
  expect(s.stretchOver).toBe(0);
  expect(s.nonFinite).toBe(0);
  expect(s.minFootRock).toBeGreaterThan(0);
  // a forced early step is a rare rescue, as the two-minute walk of scenarios.test.ts holds it: at
  // most 2 in 120 of its seconds, so 4 in these 240
  expect(s.forcedSteps).toBeLessThanOrEqual(4);
}
