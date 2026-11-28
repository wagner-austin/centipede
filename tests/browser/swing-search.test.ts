/**
 * How often a swing runs the full foothold search, on a real game's walk in Chromium (board task
 * a77014ca). The search judges each candidate spot through the whole stance it would carry, so it is
 * the costly part of a step; on main at 47bda65 (repo centipede) every swinging leg reran it on each
 * of the three own steps a frame lives. Now a swing searches on its first step, aiming the rest of its
 * arc at the spot of the shift that search chose, and once more at touchdown, which decides where it
 * lands. A swing whose first search found no foothold searches again each step until one does.
 *
 * Every call of Gait.landingShift is recorded against the swing it serves, the leg's step at the call,
 * with its answer. Each swing that ended by touching down (planted, or swinging again from a missed
 * foothold) must then have searched exactly twice if its first search found a foothold, and in any
 * case exactly once after its first found one.
 */
import { expect, test } from "vitest";
import type { Leg } from "../../src/gait.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing, as frame-cost.test.ts walks them. */
const FRAMES = 1200;

test("a swing searches once at lift-off and once at touchdown, and only until a foothold is found before that", () => {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  const gait = g.bug.gait, search = gait.landingShift.bind(gait);
  // each swing's searches, in order, by whether each found a foothold
  const found = new Map<Leg["step"], boolean[]>();
  gait.landingShift = (leg: Leg, remaining, S, D, out): number | null => {
    const shift = search(leg, remaining, S, D, out), was = found.get(leg.step) ?? [];
    found.set(leg.step, [...was, shift !== null]);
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
    const first = tries.indexOf(true);
    if (tries[0] === true) {
      firstFound++;
      expect(tries).toStrictEqual([true, tries[1]]);
    } else firstMissed++;
    // once a foothold is found, the one search left is the touchdown's, which is the last
    if (first >= 0) expect(tries.length - first).toBe(2);
  }
  // the walk made many swings of both kinds: most find a foothold first, a few swing on until one
  expect(firstFound).toBeGreaterThan(500);
  expect(firstMissed).toBeGreaterThan(0);
});
