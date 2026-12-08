/**
 * The four-minute walks formerly in footholds.test.ts, shared by eight independently scheduled files.
 * Each start is a seed: begun at different moments the walks part within their first minute and cross
 * almost no ground in common, so every walk kept is terrain covered and every walk dropped is terrain
 * given up (board task 86fd7e56 measured 25 starts, a quarter second apart over six seconds and 2.9 s,
 * visiting 2410 distinct unit cells between them, 96 to 109 each, ending up to 210 units apart).
 *
 * Eight of those 25 are kept, at their full length, each a start a real fault was caught on. On these
 * walks d343145 put a leg in the ground (4.25 s late), stretched one past its reach (5.25 s late), and
 * forced 7 to 9 early steps on five more (0, 0.5, 2.25, 2.75 and 4.75 s late); 2.9 s is the default
 * start. The five kept until ec0d50af for a margin rather than a fault (0.75, 1, 1.25 and 5.5 s late,
 * each forcing one allowed step at 697d78a, and 0.25 s, nearest rock) were dropped by the operator's
 * choice of fewer walks over cheaper ticks (board tasks d8c2b570, ec0d50af). Length is kept over count
 * because ground far from the start, in chunks streamed in on the way, is reached only late, and late
 * is where forced steps were found (230 and 240 of the 240 seconds).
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
