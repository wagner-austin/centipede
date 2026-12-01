/**
 * The frozen rows' own runs, through the selector a climbing run is held through (board task
 * 389b1076; Codex's review, message 6250): every one of the 140 runs floor-spacing-917fdeb-wide.jsonl
 * holds is driven again as its script drove it, on today's Trail on level ground (floor-run.ts). The
 * selector must hold each run to its own row: not a looser one because its body sways, nor one of
 * another speed. The rows stay as they were measured at 917fdeb, whose joints stood SPACING apart
 * along the path's arc; today's stand SPACING apart in a straight line, so on a turn 917fdeb bunched
 * its segments by the chord and today's do not (at 0.5 and no sway, 0.988 against 1). What today's
 * Trail draws is held instead to the circle oracle's spread for the row's turn and the sway at its
 * speed, with joints a straight SPACING apart (circle-oracle.ts, worked from the geometry alone),
 * widened by the rows' own SLACK: the head steps along chords of its turn, which the oracle's circle
 * does not, and drawn finer the Trail comes down to the oracle (circle-oracle.test.ts).
 */
import { describe, expect, test } from "vitest";
import { SPACING } from "../../src/dimensions.js";
import { UNDULATION_WAVELENGTH, swayAt } from "../../src/trail.js";
import { circleSpread } from "./circle-oracle.js";
import { driveFloor } from "./floor-run.js";
import { FLOOR_ROWS, SLACK, envelopeFor, fastest, tightestTurn } from "./spacing-envelope.js";

describe("each frozen run, driven again on today's Trail", () => {
  test.each(FLOOR_ROWS.map(row => [row.v, row.R, row.hz] as const))("at %s turning %s, %s a second, is held to its own row and draws within the circle's spread", (v, R, hz) => {
    const run = driveFloor(v, R, hz, 1), env = envelopeFor(fastest(run.path, run.own), tightestTurn(run.path, SPACING / 2));
    expect([env.v, env.R]).toEqual([v, R]);
    const circle = circleSpread(R, swayAt(v), UNDULATION_WAVELENGTH);
    expect(run.low).toBeGreaterThanOrEqual(circle.min - SLACK);
    expect(run.high).toBeLessThanOrEqual(circle.max + SLACK);
  });
});
