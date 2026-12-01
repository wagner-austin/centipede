/**
 * The climbing harness's spacing check on the real Game walking the floor (board task 389b1076,
 * obligation (c) of post 7a5f354c): the frozen rows prescribe a speed rather than the gait's
 * propulsion, so the same check runs on the autopilot's own walk, which speeds up, pauses, dashes and
 * turns as it likes. Every frame at TICK, one own step (drawn-spacing.ts), past the first 3 of the
 * centipede's own seconds, the drawn segment origins (body.segMat) are recorded, and the walk is held
 * to the row of the fastest its head's path was travelled and the tightest turn of that path, both in
 * the frozen rows' own terms,
 * where the body rides over the head with the trail's sideways way there (framePoint, fastest and
 * tightestTurn in tests/climb/spacing-envelope.ts; test claim on board task 389b1076).
 *
 * Red at 9c3233f, before climbing (confirmed as A1's red by Codex on board task 389b1076, message
 * 6127): makeGame() as it stands (ORIGIN_START, a fresh store), ticked 1/144 s a frame, reaches its
 * widest spacing on frame 2191, at 45.64583333333168 own seconds, 1.0816340051183218 SPACING between
 * the head at (-13.331788015358383, 0.296114307769176, 9.697982484029032) and segment 1 at
 * (-13.593531992799935, 0.40682969522316353, 9.765215250422752), against 1.0583469506823977 for its
 * row (4.5, 0.75). In plan that pair is 1.0009 apart and the whole walk at most 1.0119, within the
 * row; segment 1 stands 0.11 higher than the head. src/trail.ts lays the segments out by arc length
 * in x and z alone, so on a slope they stand farther apart than SPACING: the x/z-only trail climbing
 * extends onto the surface (A1). A failure names the frame and origins of the widest pair.
 * That red was ticked 1/144 s a frame, two own steps each; the walk now ticks one own step a frame
 * (Codex's review, message 6328 on board task 27d49884), so its path's chords are the steps the head
 * took.
 */
import { expect, test } from "vitest";
import { OWN_STEP } from "../../src/steering.js";
import { DrawnSpacing, TICK } from "./drawn-spacing.js";
import { makeGame } from "./page.js";

/** Own seconds walked, and the first ones left out while the walk sets off from rest. */
const WALK = 60;
const SETTLE = 3;

test("the autopilot's floor walk keeps its drawn spacing within the frozen row of its fastest speed and tightest turn", () => {
  const g = makeGame(), drawn = new DrawnSpacing();
  let frame = 0;
  while (g.bug.t < WALK) {
    g.tick(TICK);
    frame++;
    if (g.bug.t >= SETTLE) drawn.add(g, frame);
  }
  drawn.expectWithinRow();
  // every own step of the 57 recorded seconds
  expect(drawn.frames).toBeGreaterThanOrEqual(Math.floor(57 / OWN_STEP));
});
