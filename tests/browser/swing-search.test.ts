/**
 * How often a swing runs the full foothold search, on a real game's walk in Chromium (board task
 * a77014ca). The search judges each candidate spot through the whole stance it would carry, so it is
 * the costly part of a step; on main at 47bda65 (repo centipede) every swinging leg reran it on each
 * of the three own steps a frame lives. Now a swing searches on its first step, aiming the rest of its
 * arc at the spot of the shift that search chose, and once more at touchdown, which decides where it
 * lands. A swing whose first search found no foothold searches again each step until one does.
 *
 * Every call of Gait.landingShift is recorded against the swing it serves, the leg's step at the call,
 * with its answer and whether it ran at touchdown, the leg's phase at or past the swing's end. Each
 * swing that ended by touching down (planted, or swinging again from a missed foothold) must have made
 * exactly one touchdown search, its last; if its first search found a foothold, it made just that one
 * and the touchdown's; and once it found a foothold, the only search after it is the touchdown's, none
 * when the touchdown's was the one that found it (test claim b00bfac5, upheld: beside the trees
 * branch's start tree a swing finds its first foothold only at touchdown and plants on it).
 */
import { expect, test } from "vitest";
import type { Leg } from "../../src/gait.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing, as frame-cost.test.ts walks them. */
const FRAMES = 1200;

/** One call of the foothold search for a swing. */
interface Search {
  /** Whether it found a foothold. */
  readonly found: boolean;
  /** Whether it ran at touchdown, the leg's phase at or past the swing's end. */
  readonly touchdown: boolean;
}

test("a swing searches once at lift-off and once at touchdown, and only until a foothold is found before that", () => {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  const gait = g.bug.gait, search = gait.landingShift.bind(gait);
  // each swing's searches, in order: whether each found a foothold, and whether it ran at touchdown
  const found = new Map<Leg["step"], Search[]>();
  gait.landingShift = (leg: Leg, remaining, S, D, out): number | null => {
    const step = leg.step, shift = search(leg, remaining, S, D, out), was = found.get(step) ?? [];
    found.set(step, [...was, { found: shift !== null, touchdown: step.kind === "swinging" && leg.p >= step.end }]);
    return shift;
  };
  // how each swing ended: touched down, or held up off the ground on a raised front
  const ended = new Map<Leg["step"], "touchdown" | "aerial">();
  const last = new Map(gait.legs.map(l => [l, l.step]));
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < FRAMES; k++) {
    g.tick(DT);
    for (const leg of gait.legs) {
      const was = last.get(leg);
      if (was !== undefined && was.kind === "swinging" && was !== leg.step) ended.set(was, leg.step.kind === "aerial" ? "aerial" : "touchdown");
      last.set(leg, leg.step);
    }
  }
  let firstFound = 0, firstMissed = 0;
  for (const [swing, how] of ended) {
    if (how !== "touchdown") continue;
    const tries = found.get(swing) ?? [];
    // one touchdown search, and it is the last
    expect(tries.map(t => t.touchdown)).toStrictEqual([...tries.slice(1).map(() => false), true]);
    const first = tries.findIndex(t => t.found);
    if (tries[0]?.found === true) {
      firstFound++;
      expect(tries).toHaveLength(2);
    } else firstMissed++;
    // once a foothold is found, the one search left is the touchdown's, or none if that one found it
    if (first >= 0) expect(tries.length - first).toBe(tries[first]?.touchdown === true ? 1 : 2);
  }
  // the walk made many swings of both kinds: most find a foothold first, a few swing on until one
  expect(firstFound).toBeGreaterThan(500);
  expect(firstMissed).toBeGreaterThan(0);
});
