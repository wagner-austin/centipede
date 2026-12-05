/**
 * The drawn spacing of a real Game's centipede climbing the trunk ahead of its start and coming back
 * down it (board task 389b1076, A1; decision 7e66c019): full stick ahead runs the head into the
 * trunk, over the concave foot where the soil meets the bark and up it; full stick back carries the
 * wish onto the bark pulled away from the trunk, down it and off its foot onto the soil again, where
 * the walk ends 3 own seconds later. Every frame at TICK, one own step, past the first 3 of the
 * centipede's own seconds, the drawn segment origins (body.segMat) are recorded, and the walk is held
 * to the frozen row of the fastest its head's path was travelled and the tightest turn of that path,
 * in the rows' own terms (drawn-spacing.ts over tests/climb/spacing-envelope.ts), as the floor walk is
 * (climb-floor-spacing.test.ts).
 *
 * Red at 29d04ce (repo centipede), whose segments stood BODY_H along a way out that turns at the foot:
 * a failure names the frame and the drawn origins of the widest and the narrowest pair.
 */
import { expect, test } from "vitest";
import { OWN_STEP, climbing } from "../../src/steering.js";
import { DrawnSpacing, TICK } from "./drawn-spacing.js";
import { makeGame } from "./page.js";

/** Own seconds left out while the walk sets off from rest. */
const SETTLE = 3;
/** Own seconds driven up the sapling trunk; the most driven back down it; and those walked on once off its foot. */
const UP = 12.5, DOWN = 50, OFF = 3;
/** Frames of TICK in `own` own seconds. */
const frames = (own: number): number => Math.round(own / OWN_STEP);

test("climbing the trunk ahead and coming back down it, the drawn spacing stays within the frozen row of its fastest speed and tightest turn", () => {
  const g = makeGame(), drawn = new DrawnSpacing();
  let frame = 0, onBark = 0;
  const record = (): void => {
    g.tick(TICK);
    frame++;
    if (climbing(g.bug.trail.head)) onBark++;
    if (g.bug.t >= SETTLE) drawn.add(g, frame);
  };
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < frames(UP); k++) record();
  // up the trunk for 3 own seconds at least, and on it still
  expect(onBark).toBeGreaterThan(frames(3));
  expect(climbing(g.bug.trail.head)).toBe(true);
  g.stick.updatePosition(0, 1);
  let down = 0;
  while (down < frames(DOWN) && climbing(g.bug.trail.head)) { record(); down++; }
  // off its foot onto the soil again, and on for 3 own seconds
  expect(climbing(g.bug.trail.head)).toBe(false);
  for (let k = 0; k < frames(OFF); k++) record();
  drawn.expectWithinRow();
});
