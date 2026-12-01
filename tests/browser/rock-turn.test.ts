/**
 * A real Game's head driven at full stick into a rock turns no faster than Steering's turn limit,
 * and its body follows it as the frozen floor rows say it should (board task 27d49884, A1 and A2).
 * makeGame() with the stick held at (0, -1) walks its head into a rock's clearance ring at about own
 * t 3.23 (MEASURED on board task 27d49884 at 1/144 s a frame), on the floor until it meets the trunk
 * ahead. It is ticked at TICK, one own step a frame (drawn-spacing.ts), so each frame is one step of
 * Steering and the Trail: the steps are what is held, not frames of several (Codex's review, message
 * 6328 on board task 27d49884).
 *
 * A1: on every own step on the floor its heading turns by no more than the most the limit lets it in
 * OWN_STEP, v / MIN_TURN_RADIUS + 0.15 radians each own second at the faster of the speeds it began
 * and ended the step at (v only rises or falls toward its target within a step), and its head stays
 * out of every rock's ring.
 *
 * A2: from the first 3 own seconds on, the floor walk's head path turns no tighter than the frozen
 * rows' tightest radius, 0.5, and its drawn spacing stays within the row its fastest step and
 * tightest turn select (drawn-spacing.ts), as the floor and trunk walks are held.
 *
 * Both red at 897f08f (repo centipede) with only Steering.turnRate's clearOfRings call removed, where
 * the hard limit sets the heading along the ring at once: a failure names the step, its own t, the
 * turn and the most the limit allowed, or the path's tightest turn, or the pair drawn outside the row.
 */
import { expect, test } from "vitest";
import { CLEARANCE, OWN_STEP, climbing } from "../../src/steering.js";
import { angleDiff } from "../../src/util.js";
import { DrawnSpacing, TICK } from "./drawn-spacing.js";
import { makeGame } from "./page.js";

/** Own seconds driven at most: the head reaches the trunk well before. */
const DRIVE = 50;
/** Steering's tightest turn, v / MIN_TURN_RADIUS, and what it adds for a near-stationary head (src/steering.ts turnRate). */
const MIN_TURN_RADIUS = 0.75, CREEP_TURN = 0.15;
/** Own seconds left out while the walk sets off from rest, as the floor and trunk walks leave them. */
const SETTLE = 3;
/** The own time the head meets the rock (MEASURED on board task 27d49884): the walk must pass it. */
const ROCK_T = 3.229;
/** The frozen floor rows' tightest radius (tests/climb/floor-spacing-917fdeb-wide.jsonl, read by hand): a path turning tighter has no row. */
const TIGHTEST_ROW = 0.5;

/**
 * Drive the head at full stick (0, -1) to the trunk ahead, calling `step` after each own step on the floor.
 *
 * Returns:
 *   number: the own time of the last step on the floor.
 */
function driveToTrunk(step: (g: ReturnType<typeof makeGame>, k: number, was: number, v0: number) => void): number {
  const g = makeGame();
  g.stick.updatePosition(0, -1);
  let last = 0;
  for (let k = 1; k <= Math.round(DRIVE / OWN_STEP) && !climbing(g.bug.trail.head); k++) {
    const was = g.bug.trail.heading, v0 = g.bug.steer.v;
    g.tick(TICK);
    if (climbing(g.bug.trail.head)) break;
    last = g.bug.t;
    step(g, k, was, v0);
  }
  // the whole way to the trunk
  expect(climbing(g.bug.trail.head)).toBe(true);
  return last;
}

test("driven into a rock at full stick, the head turns no faster than the turn limit on any own step, and stays out of its ring", () => {
  let worst = "", worstOver = 0, inside = "", steps = 0;
  const floor = driveToTrunk((g, k, was, v0) => {
    steps++;
    const turned = Math.abs(angleDiff(g.bug.trail.heading, was));
    const most = (Math.max(v0, g.bug.steer.v) / MIN_TURN_RADIUS + CREEP_TURN) * OWN_STEP;
    if (turned - most > worstOver) {
      worstOver = turned - most;
      worst = `step ${String(k)}, own t ${String(g.bug.t)}: turned ${String(turned)} against ${String(most)}`;
    }
    const h = g.bug.trail.head;
    for (const r of g.world.rocks) {
      const d = Math.hypot(h.x - r.x, h.z - r.z) - (r.r + CLEARANCE);
      if (d < -1e-9 && inside === "") inside = `step ${String(k)}: the head ${String(-d)} inside the ring of the rock at (${String(r.x)}, ${String(r.z)})`;
    }
  });
  // past the rock, every step held
  expect(floor).toBeGreaterThan(ROCK_T);
  expect(steps).toBe(Math.round(floor / OWN_STEP));
  expect(worstOver, worst).toBe(0);
  expect(inside).toBe("");
});

test("driven past the rock at full stick, the head path turns no tighter than the frozen rows' 0.5, and the drawn spacing stays within its row", () => {
  const drawn = new DrawnSpacing();
  const floor = driveToTrunk((g, k) => { if (g.bug.t >= SETTLE) drawn.add(g, k); });
  // the rock is past the settling, and every own step from it to the trunk is recorded
  expect(floor).toBeGreaterThan(ROCK_T);
  expect(drawn.frames).toBeGreaterThan((floor - ROCK_T) / OWN_STEP);
  expect(drawn.turn()).toBeGreaterThanOrEqual(TIGHTEST_ROW);
  drawn.expectWithinRow();
});
