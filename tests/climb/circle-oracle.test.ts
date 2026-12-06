/**
 * The circle oracle (circle-oracle.ts) against values worked by hand, against itself read ten times as
 * finely, and against the Trail it stands in for (board task 389b1076): today's Trail, its joints a
 * straight SPACING apart, driven with its head's steps cut ever finer, comes down to the oracle's
 * spread, the gap shrinking as the square of the step; at the steps the rows were driven at, the gap
 * is within the rows' own SLACK.
 *
 * 917fdeb's rows are not held to it: that Trail laid its joints SPACING along its path of chords, and
 * its rows lie up to 0.0067 outside the spread of joints SPACING along the circle (measured at
 * 5.2 turning 0.5, 2026-11-29), which no finer run of 917fdeb's Trail here can tell apart into its
 * steps' part and its joints'.
 */
import { describe, expect, test } from "vitest";
import { SEGMENTS, SPACING, segS } from "../../src/dimensions.js";
import { UNDULATION_WAVELENGTH, swayAt } from "../../src/trail.js";
import { PHASES, circleSpread, pairSpacing, phaseRemainder } from "./circle-oracle.js";
import { driveFloor } from "./floor-run.js";
import { SLACK } from "./spacing-envelope.js";

const RADII = [Infinity, 5, 2, 1, 0.75, 0.6, 0.5];

describe("a pair's spacing", () => {
  test("is the distance between two points on circles of their own radii a joint's chord apart, over SPACING", () => {
    // straight, unswayed: the joints' own distance; swayed apart by SPACING across: sqrt 2 of it
    expect(pairSpacing(Infinity, 0, 0, 1)).toBe(1);
    expect(pairSpacing(Infinity, 0, SPACING, 1)).toBeCloseTo(Math.SQRT2, 14);
    // both swayed 0.1 out of a circle of radius 1: on a circle of 1.1 at the same angle, so 1.1 times
    // the chord; in, 0.9 times
    expect(pairSpacing(1, 0.1, 0.1, 1)).toBeCloseTo(1.1, 14);
    expect(pairSpacing(1, 0.1, 0.1, -1)).toBeCloseTo(0.9, 14);
    // one at the circle, one 0.1 out of a circle of radius 1: by the law of cosines over the chord's
    // angle, 2 asin(SPACING / 2)
    const delta = 2 * Math.asin(SPACING / 2), worked = Math.sqrt(1 + 1.21 - 2.2 * Math.cos(delta)) / SPACING;
    expect(pairSpacing(1, 0, 0.1, 1)).toBeCloseTo(worked, 14);
  });
});

describe("a circle's spread", () => {
  test("is the joints' own distance where the body does not sway, on any circle", () => {
    for (const R of RADII) expect(circleSpread(R, 0, UNDULATION_WAVELENGTH)).toStrictEqual({ min: 1, max: 1 });
  });

  test("holds every phase read ten times as finely, within its remainder of them", () => {
    for (const R of [Infinity, 1, 0.5]) {
      const A = 0.045, spread = circleSpread(R, A, UNDULATION_WAVELENGTH), rest = phaseRemainder(R, A);
      let min = Infinity, max = 0;
      for (let p = 0; p < 10 * PHASES; p++) {
        const phi = (2 * Math.PI * p) / (10 * PHASES);
        const u = (k: number): number => A * Math.sin((2 * Math.PI * segS(k)) / UNDULATION_WAVELENGTH - phi);
        for (let i = 0; i + 1 < SEGMENTS; i++) {
          for (const sigma of [1, -1]) { const f = pairSpacing(R, u(i), u(i + 1), sigma); min = Math.min(min, f); max = Math.max(max, f); }
        }
      }
      expect(rest).toBeGreaterThan(0);
      expect(spread.min).toBeLessThanOrEqual(min);
      expect(spread.max).toBeGreaterThanOrEqual(max);
      expect(min - spread.min).toBeLessThanOrEqual(rest + 1e-15);
      expect(spread.max - max).toBeLessThanOrEqual(rest + 1e-15);
    }
  });

  test("only widens as the turn tightens and the sway grows", () => {
    const sways = [0, 0.0225, 0.045];
    for (const A of sways) for (let k = 1; k < RADII.length; k++) {
      const wide = circleSpread(RADII[k - 1] ?? Infinity, A, UNDULATION_WAVELENGTH), tight = circleSpread(RADII[k] ?? Infinity, A, UNDULATION_WAVELENGTH);
      expect(tight.min).toBeLessThanOrEqual(wide.min);
      expect(tight.max).toBeGreaterThanOrEqual(wide.max);
    }
    for (const R of RADII) for (let k = 1; k < sways.length; k++) {
      const less = circleSpread(R, sways[k - 1] ?? 0, UNDULATION_WAVELENGTH), more = circleSpread(R, sways[k] ?? 0, UNDULATION_WAVELENGTH);
      expect(more.min).toBeLessThanOrEqual(less.min);
      expect(more.max).toBeGreaterThanOrEqual(less.max);
    }
  });

  test("is refused by name where a segment would sway through the circle's middle, or no chord of SPACING fits", () => {
    expect(() => circleSpread(0.04, 0.045, UNDULATION_WAVELENGTH)).toThrow(/^CIRCLE_TOO_TIGHT: a circle of radius 0\.04 under a sway of 0\.045$/);
    expect(() => circleSpread(0.13, 0, UNDULATION_WAVELENGTH)).toThrow(/^CIRCLE_TOO_TIGHT: a circle of radius 0\.13 under a sway of 0$/);
    expect(circleSpread(SPACING / 2, 0, UNDULATION_WAVELENGTH)).toStrictEqual({ min: 1, max: 1 });
  });
});

describe("today's Trail", () => {
  test("its head's steps cut finer, comes down to the circle's spread", () => {
    // at the tightest, fastest rows, at 60 frames a second: the head steps v / 60 along chords of its
    // turn, and the spread it draws lies outside the circle's by under SLACK; cut 4 times finer, by
    // under a sixth of that, as the square of the step would have it a sixteenth; 16 times, by under
    // 2e-4
    for (const v of [3.105, 5.2]) for (const R of [1, 0.5]) {
      const circle = circleSpread(R, swayAt(v), UNDULATION_WAVELENGTH);
      const out = (fine: number): number => { const run = driveFloor(v, R, 60, fine); return Math.max(circle.min - run.low, run.high - circle.max, 0); };
      const coarse = out(1), four = out(4), sixteen = out(16);
      expect(coarse).toBeLessThan(SLACK);
      expect(coarse).toBeGreaterThan(0);
      expect(four).toBeLessThan(coarse / 3);
      expect(sixteen).toBeLessThan(2e-4);
    }
  }, 120000);
});
