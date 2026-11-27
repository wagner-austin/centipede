/**
 * The centipede's own clock, on two real games' centipedes in Chromium: a frame of the wall clock is
 * lived as three times as many of its own seconds, in as few equal steps of at most a sixtieth of its
 * own second as cover them, so one long frame walks it exactly where the same time in short frames does.
 */
import { describe, expect, test } from "vitest";
import type { Game } from "../../src/game.js";
import { at } from "../../src/util.js";
import { makeGame } from "./page.js";

/** Where the walk has got to: the head, its heading and speed, and every foot. */
function walked(g: Game): number[] {
  const { head, heading } = g.bug.trail;
  return [g.bug.t, head.x, head.z, heading, g.bug.steer.v, ...g.bug.gait.legs.flatMap(l => [l.foot.x, l.foot.y, l.foot.z])];
}

describe("a frame of the centipede's life", () => {
  // [wall seconds in a frame, the steps it is lived in], worked by hand: three of its own seconds to
  // each one of the wall clock, cut into ceil(own * 60) equal steps
  const frames: readonly (readonly [number, number])[] = [
    [1 / 180, 1],    // own 1/60: one whole step
    [1 / 179, 2],    // own 3/179, just over a sixtieth: two
    [1 / 120, 2],    // own 1/40: two of 1/80
    [1 / 60, 3],     // own 1/20: three of 1/60
    [0.045, 9],      // own 0.135, near the loop's longest frame: 8.1 sixtieths, so nine of 0.015
  ];
  test.each(frames)("of %f wall seconds is lived in %i equal steps of its own, each a sixtieth or shorter", (wall, n) => {
    const once = makeGame(), split = makeGame();
    for (const g of [once, split]) g.bug.steer.auto = true;
    // a short frame of wall/n is one step of its own on its own, so the split walk takes exactly n steps
    // a frame; two of its own seconds, short enough that rounding in the two step lengths stays unseen
    const count = Math.round(2 / (3 * wall));
    for (let k = 0; k < count; k++) {
      once.bug.update(wall);
      for (let j = 0; j < n; j++) split.bug.update(wall / n);
    }
    const a = walked(once), b = walked(split);
    expect(at(a, 0)).toBeCloseTo(count * 3 * wall, 9);
    expect(at(a, 4)).toBeGreaterThan(0);
    a.forEach((v, k) => { expect(v).toBeCloseTo(at(b, k), 6); });
  });
});
