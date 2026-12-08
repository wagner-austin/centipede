/**
 * The drawn spacing of a real Game's centipede climbing the trunk ahead of its start and coming back
 * down it (board task 389b1076, A1; decision 7e66c019): body-relative forward steering runs the head
 * into the trunk along the original -0.15 rad approach, over the concave foot where the soil meets the
 * bark and up it; a gentle U-turn on the bark carries the centipede back down the trunk and off its
 * foot onto the soil again, where the walk ends 3 own seconds later. Every frame at TICK, one own step,
 * past the first 3 of the centipede's own seconds, the drawn segment origins (body.segMat) are recorded,
 * and the walk is held to the frozen row of the fastest its head's path was travelled and the tightest
 * turn of that path, in the rows' own terms (drawn-spacing.ts over tests/climb/spacing-envelope.ts), as
 * the floor walk is (climb-floor-spacing.test.ts).
 *
 * Red at 29d04ce (repo centipede), whose segments stood BODY_H along a way out that turns at the foot:
 * a failure names the frame and the drawn origins of the widest and the narrowest pair.
 */
import { expect, test } from "vitest";
import { OWN_STEP, climbing } from "../../src/steering.js";
import { angleDiff } from "../../src/util.js";
import { DrawnSpacing, TICK } from "./drawn-spacing.js";
import { makeGame } from "./page.js";

/** Own seconds left out while the walk sets off from rest. */
const SETTLE = 3;
/** Own seconds driven up the sapling trunk; the most driven back down it; and those walked on once off its foot. */
const UP = 12.5, DOWN = 50, OFF = 3;
/** Floor approach heading toward the sapling trunk (matches the original camera-away approach). */
const APPROACH_HEADING = -0.15;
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
  for (let k = 0; k < frames(UP); k++) {
    const sx = !climbing(g.bug.trail.head) ? Math.max(-1, Math.min(1, -angleDiff(APPROACH_HEADING, g.bug.trail.heading) / 0.5)) : 0;
    g.stick.updatePosition(sx, -Math.sqrt(Math.max(0, 1 - sx * sx)));
    record();
  }
  // up the trunk for 3 own seconds at least, and on it still
  expect(onBark).toBeGreaterThan(frames(3));
  expect(climbing(g.bug.trail.head)).toBe(true);
  let down = 0, turned = false;
  while (down < frames(DOWN) && climbing(g.bug.trail.head)) {
    if (!turned && g.bug.trail.fwd.y < -0.9) turned = true;
    g.stick.updatePosition(turned ? 0 : -0.5, turned ? -1 : -0.86);
    record();
    down++;
  }
  // off its foot onto the soil again, and on for 3 own seconds
  expect(climbing(g.bug.trail.head)).toBe(false);
  g.stick.updatePosition(0, -1);
  for (let k = 0; k < frames(OFF); k++) record();
  drawn.expectWithinRow();
});
